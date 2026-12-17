import { getAdmin, json } from "../../auth/_auth.js";

function clientId(params) {
  const id = Number(params.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function counts(db, id) {
  const row = await db.prepare(`
    SELECT
      SUM(CASE WHEN status='scheduled' THEN 1 ELSE 0 END) AS scheduled_count,
      SUM(CASE WHEN status='scheduled' AND scheduled_at <= datetime('now') THEN 1 ELSE 0 END) AS overdue_count,
      SUM(CASE WHEN status='publishing' THEN 1 ELSE 0 END) AS publishing_count
    FROM posts WHERE client_id=?
  `).bind(id).first();
  return { scheduled_count: Number(row?.scheduled_count || 0), overdue_count: Number(row?.overdue_count || 0), publishing_count: Number(row?.publishing_count || 0) };
}

export async function onRequestGet({ request, env, params }) {
  if (!await getAdmin(request, env)) return json({ ok:false, error:"unauthorized" }, 401);
  const id = clientId(params);
  if (!id) return json({ ok:false, error:"invalid_client_id" }, 400);
  const client = await env.DB.prepare("SELECT id,status,backlog_hold_before FROM clients WHERE id=?").bind(id).first();
  if (!client) return json({ ok:false, error:"client_not_found" }, 404);
  return json({ ok:true, data:{ ...client, ...(await counts(env.DB,id)) } });
}

export async function onRequestPost({ request, env, params }) {
  if (!await getAdmin(request, env)) return json({ ok:false, error:"unauthorized" }, 401);
  const id = clientId(params);
  if (!id) return json({ ok:false, error:"invalid_client_id" }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ ok:false, error:"invalid_json" }, 400); }
  const action = String(body?.action || "");
  const client = await env.DB.prepare("SELECT id,status,backlog_hold_before FROM clients WHERE id=?").bind(id).first();
  if (!client) return json({ ok:false, error:"client_not_found" }, 404);

  if (action === "pause") {
    const result = await env.DB.prepare("UPDATE clients SET status='paused',updated_at=datetime('now') WHERE id=? AND status='active' AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.client_id=clients.id AND p.status='publishing')").bind(id).run();
    if (!result.meta?.changes) {
      const latest = await env.DB.prepare("SELECT status FROM clients WHERE id=?").bind(id).first();
      const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE client_id=? AND status='publishing'").bind(id).first();
      if (latest?.status === "active" && Number(pending?.n || 0) > 0) return json({ ok:false, error:"publishing_in_progress", publishing_count:Number(pending.n), detail:"仍有貼文正在發布或等待人工核實。請先處理完成，再暫停客戶。" }, 409);
      return json({ ok:false, error:"client_not_active", detail:"客戶目前並非啟用狀態。" }, 409);
    }
  } else if (action === "resume") {
    if (client.status !== "paused") return json({ ok:false, error:"client_not_paused", detail:"客戶目前並非暫停狀態。" }, 409);
    const c = await counts(env.DB,id);
    if (c.overdue_count > 0) {
      await env.DB.prepare("UPDATE clients SET status='active',backlog_hold_before=datetime('now'),updated_at=datetime('now') WHERE id=? AND status='paused'").bind(id).run();
    } else {
      await env.DB.prepare("UPDATE clients SET status='active',backlog_hold_before=NULL,updated_at=datetime('now') WHERE id=? AND status='paused'").bind(id).run();
    }
  } else if (action === "release_backlog") {
    if (client.status !== "active" || !client.backlog_hold_before) return json({ ok:false, error:"no_backlog_hold", detail:"目前沒有等待確認的逾期排程。" }, 409);
    await env.DB.prepare("UPDATE clients SET backlog_hold_before=NULL,updated_at=datetime('now') WHERE id=? AND backlog_hold_before IS NOT NULL").bind(id).run();
  } else if (action === "archive") {
    const c = await counts(env.DB,id);
    if (c.scheduled_count > 0 && body.confirm_pending !== true) {
      return json({ ok:false, error:"pending_scheduled_posts", pending_count:c.scheduled_count, overdue_count:c.overdue_count, detail:"仍有尚未發布的排程貼文。請確認後再封存。" }, 409);
    }
    await env.DB.prepare("UPDATE clients SET status='archived',updated_at=datetime('now') WHERE id=?").bind(id).run();
  } else {
    return json({ ok:false, error:"invalid_lifecycle_action" }, 400);
  }

  const updated = await env.DB.prepare("SELECT id,status,backlog_hold_before FROM clients WHERE id=?").bind(id).first();
  return json({ ok:true, data:{ ...updated, ...(await counts(env.DB,id)) } });
}