import { getAdmin, json } from "../../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function canonicalThreadsPermalink(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" ||
        !["threads.com", "www.threads.com", "threads.net", "www.threads.net"].includes(url.hostname) ||
        !/\/post\/[^/]+/.test(url.pathname)) return null;
    const path = url.pathname.replace(/\/+$/, "");
    return "https://threads.com" + path;
  } catch {
    return null;
  }
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = positiveId(params.id);
  if (!id) return json({ ok: false, error: "invalid_post_id" }, 400);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const action = String(body.action || "");

  // A publishing request must be stale for at least 15 minutes before manual recovery.
  const stale = await env.DB.prepare(
    "SELECT id, status FROM posts WHERE id = ? AND status = 'publishing' AND updated_at <= datetime('now', '-15 minutes') LIMIT 1"
  ).bind(id).first();
  if (!stale) return json({ ok: false, error: "recovery_not_available", detail: "貼文仍在發布中，或尚未超過 15 分鐘安全等待時間。請稍後再檢查。" }, 409);

  if (action === "confirm_published") {
    const permalink = canonicalThreadsPermalink(body.permalink);
    if (!permalink) {
      return json({ ok: false, error: "valid_threads_permalink_required", detail: "請輸入有效的 Threads 貼文網址。" }, 400);
    }
    const media = JSON.stringify({ manually_verified: true, permalink });
    const result = await env.DB.prepare(
      "UPDATE posts SET status='published', remote_post_id=NULL, published_at=datetime('now'), media_json=?, last_error='已由管理員在 Threads 核實發布；等待歷史同步配對貼文 ID。', updated_at=datetime('now') WHERE id=? AND status='publishing' AND updated_at <= datetime('now','-15 minutes')"
    ).bind(media, id).run();
    if (!result.meta?.changes) return json({ ok: false, error: "recovery_conflict" }, 409);
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'success', ?)")
      .bind(id, "Admin verified published on Threads: " + permalink).run();
    return json({ ok: true, status: "published", manually_verified: true, awaiting_history_sync: true });
  }

  if (action === "confirm_not_published") {
    const result = await env.DB.prepare(
      "UPDATE posts SET status='failed', media_json=NULL, last_error='管理員已核實 Threads 帳戶沒有這篇貼文；可重新準備發布。', updated_at=datetime('now') WHERE id=? AND status='publishing' AND updated_at <= datetime('now','-15 minutes')"
    ).bind(id).run();
    if (!result.meta?.changes) return json({ ok: false, error: "recovery_conflict" }, 409);
    await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
      .bind(id, "Admin verified post was not published; container cleared for a fresh attempt.").run();
    return json({ ok: true, status: "failed", retry_requires_prepare: true });
  }

  return json({ ok: false, error: "invalid_recovery_action" }, 400);
}
