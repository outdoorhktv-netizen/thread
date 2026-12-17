import { getAdmin, json } from "../../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = positiveId(params.id);
  if (!id) return json({ ok: false, error: "invalid_post_id" }, 400);

  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const timestamp = Date.parse(String(body.scheduled_at || ""));
  if (!Number.isFinite(timestamp)) return json({ ok: false, error: "invalid_schedule_time", detail: "請選擇有效的發布日期及時間。" }, 400);
  if (timestamp < Date.now() + 60000) return json({ ok: false, error: "schedule_too_soon", detail: "排程時間必須至少比現在晚 1 分鐘。" }, 400);

  const post = await env.DB.prepare(`
    SELECT p.id, p.client_id, p.status, p.post_text, p.threads_account_id,
           c.status AS client_status
    FROM posts p
    JOIN clients c ON c.id = p.client_id
    WHERE p.id = ? LIMIT 1
  `).bind(id).first();
  if (!post) return json({ ok: false, error: "post_not_found" }, 404);
  if (post.client_status !== "active") {
    return json({ ok: false, error: "client_inactive", detail: "此客戶已暫停或封存，請先恢復客戶狀態再安排發布。" }, 409);
  }
  if (!["draft", "failed", "scheduled"].includes(post.status)) return json({ ok: false, error: "post_not_schedulable" }, 409);
  if (!post.threads_account_id || !String(post.post_text || "").trim()) return json({ ok: false, error: "post_incomplete" }, 400);

  const account = await env.DB.prepare(`
    SELECT id FROM threads_accounts
    WHERE id = ? AND client_id = ? AND connection_status = 'connected' AND access_token_encrypted IS NOT NULL
    LIMIT 1
  `).bind(post.threads_account_id, post.client_id).first();
  if (!account) return json({ ok: false, error: "connected_account_required" }, 400);

  const utc = new Date(timestamp).toISOString().slice(0, 19).replace("T", " ");
  const result = await env.DB.prepare(`
    UPDATE posts SET status = 'scheduled', scheduled_at = ?, media_json = NULL,
      last_error = NULL, updated_at = datetime('now')
    WHERE id = ? AND status IN ('draft','failed','scheduled')
  `).bind(utc, id).run();
  if (!result.meta?.changes) return json({ ok: false, error: "schedule_update_conflict" }, 409);
  return json({ ok: true, id, status: "scheduled", scheduled_at: utc });
}
