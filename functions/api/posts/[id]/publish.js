import { getAdmin, json } from "../../auth/_auth.js";
import { decryptThreadsToken } from "../../accounts/_crypto.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function hasPublishScope(value) {
  try {
    const scopes = JSON.parse(value || "[]");
    return Array.isArray(scopes) && scopes.includes("threads_content_publish");
  } catch {
    return String(value || "").split(/[ ,]+/).includes("threads_content_publish");
  }
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = positiveId(params.id);
  if (!id) return json({ ok: false, error: "invalid_post_id" }, 400);

  const row = await env.DB.prepare(`
    SELECT p.id, p.status, p.media_json, a.threads_user_id,
           a.access_token_encrypted, a.granted_scopes, a.connection_status
    FROM posts p
    JOIN threads_accounts a ON a.id = p.threads_account_id AND a.client_id = p.client_id
    WHERE p.id = ? LIMIT 1
  `).bind(id).first();
  if (!row) return json({ ok: false, error: "post_or_account_not_found" }, 404);
  if (row.status === "published") return json({ ok: false, error: "already_published" }, 409);
  if (row.status === "publishing") return json({ ok: false, error: "publish_in_progress" }, 409);
  if (row.connection_status !== "connected" || !row.access_token_encrypted) {
    return json({ ok: false, error: "connected_account_required" }, 400);
  }
  if (!hasPublishScope(row.granted_scopes)) {
    return json({ ok: false, error: "publish_permission_required" }, 403);
  }

  let container = null;
  try { container = row.media_json ? JSON.parse(row.media_json) : null; } catch {}
  if (!container?.container_id || !container?.container_created_at) {
    return json({ ok: false, error: "prepare_post_first" }, 409);
  }
  const readyAt = Date.parse(container.container_created_at) + 30000;
  if (!Number.isFinite(readyAt) || Date.now() < readyAt) {
    return json({ ok: false, error: "container_not_ready", retry_after_seconds: Math.max(1, Math.ceil((readyAt - Date.now()) / 1000)) }, 409);
  }

  let token;
  try { token = await decryptThreadsToken(row.access_token_encrypted, env); }
  catch { return json({ ok: false, error: "token_decryption_failed" }, 500); }

  const claim = await env.DB.prepare(`
    UPDATE posts SET status = 'publishing', updated_at = datetime('now')
    WHERE id = ? AND status IN ('draft','failed')
  `).bind(id).run();
  if (!claim.meta?.changes) return json({ ok: false, error: "publish_in_progress" }, 409);

  const form = new URLSearchParams({ creation_id: String(container.container_id), access_token: token });
  let response, data;
  try {
    response = await fetch(`https://graph.threads.com/v1.0/${encodeURIComponent(row.threads_user_id)}/threads_publish`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form
    });
    data = await response.json();
  } catch {
    await env.DB.prepare("UPDATE posts SET last_error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'publishing'")
      .bind("Threads API 暫時無法連接；發布結果未能確認。請先到 Threads 帳戶核實，勿直接重試。", id).run();
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
      .bind(id, "Publish outcome unknown; manual verification required.").run();
    return json({ ok: false, error: "publish_outcome_unknown", detail: "發布結果未能確認。請先檢查 Threads，避免重複發布。", needs_manual_review: true }, 502);
  }

  if (!response.ok) {
    const message = data?.error?.message || "Meta 明確拒絕發布貼文。";
    // A definite Meta rejection makes this container unsuitable for a retry.
    await env.DB.prepare("UPDATE posts SET status = 'failed', media_json = NULL, last_error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'publishing'")
      .bind(message.slice(0, 500), id).run();
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
      .bind(id, message.slice(0, 500)).run();
    return json({ ok: false, error: "publish_failed", detail: message.slice(0, 300), retry_requires_prepare: true }, 502);
  }
  if (!data?.id) {
    const message = "Threads 回應未包含貼文 ID，發布結果未能確認。請先到 Threads 帳戶核實，勿直接重試。";
    await env.DB.prepare("UPDATE posts SET last_error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'publishing'")
      .bind(message, id).run();
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
      .bind(id, "Publish response lacked a post ID; manual verification required.").run();
    return json({ ok: false, error: "publish_outcome_unknown", detail: message, needs_manual_review: true }, 502);
  }

  await env.DB.prepare(`
    UPDATE posts SET status = 'published', remote_post_id = ?,
      published_at = datetime('now'), last_error = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).bind(String(data.id), id).run();
  await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'success', ?)")
    .bind(id, "Published Threads post ID: " + String(data.id)).run();
  return json({ ok: true, status: "published", remote_post_id: String(data.id) });
}
