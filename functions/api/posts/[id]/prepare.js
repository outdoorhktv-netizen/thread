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
    SELECT p.id, p.post_text, p.status, p.media_json, a.id AS account_id,
           a.threads_user_id, a.access_token_encrypted, a.granted_scopes,
           a.connection_status, c.status AS client_status
    FROM posts p
    JOIN threads_accounts a ON a.id = p.threads_account_id AND a.client_id = p.client_id
    JOIN clients c ON c.id = p.client_id
    WHERE p.id = ? LIMIT 1
  `).bind(id).first();
  if (!row) return json({ ok: false, error: "post_or_account_not_found" }, 404);
  if (row.client_status !== "active") {
    return json({ ok: false, error: "client_inactive", detail: "此客戶已暫停或封存，不能準備發布貼文。請先恢復客戶狀態。" }, 409);
  }
  if (row.status === "published") return json({ ok: false, error: "already_published" }, 409);
  if (!["draft", "failed"].includes(row.status)) return json({ ok: false, error: "post_not_ready" }, 409);
  if (row.connection_status !== "connected" || !row.access_token_encrypted) {
    return json({ ok: false, error: "connected_account_required" }, 400);
  }
  if (!hasPublishScope(row.granted_scopes)) {
    return json({ ok: false, error: "publish_permission_required" }, 403);
  }
  let previous = null;
  try { previous = row.media_json ? JSON.parse(row.media_json) : null; } catch {}
  if (previous?.container_id) {
    const readyAt = Date.parse(previous.container_created_at || "") + 30000;
    return json({
      ok: true, prepared: true, already_prepared: true,
      container_ready: Date.now() >= readyAt,
      publish_after: new Date(readyAt).toISOString()
    });
  }

  let token;
  try { token = await decryptThreadsToken(row.access_token_encrypted, env); }
  catch { return json({ ok: false, error: "token_decryption_failed" }, 500); }

  const form = new URLSearchParams({
    media_type: "TEXT",
    text: row.post_text,
    access_token: token
  });
  let response, data;
  try {
    response = await fetch(`https://graph.threads.com/v1.0/${encodeURIComponent(row.threads_user_id)}/threads`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form
    });
    data = await response.json();
  } catch {
    return json({ ok: false, error: "threads_api_unavailable" }, 502);
  }
  if (!response.ok || !data?.id) {
    const message = data?.error?.message || "Meta 無法建立貼文容器。";
    await env.DB.prepare("UPDATE posts SET last_error = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(message.slice(0, 500), id).run();
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
      .bind(id, message.slice(0, 500)).run();
    return json({ ok: false, error: "container_creation_failed", detail: message.slice(0, 300) }, 502);
  }

  const createdAt = new Date().toISOString();
  await env.DB.prepare(`
    UPDATE posts SET media_json = ?, last_error = NULL, updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify({ container_id: String(data.id), container_created_at: createdAt }), id).run();
  await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'started', ?)")
    .bind(id, "Threads media container created").run();

  return json({
    ok: true, prepared: true, container_ready: false,
    publish_after: new Date(Date.now() + 30000).toISOString()
  });
}
