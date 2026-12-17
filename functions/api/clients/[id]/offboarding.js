import { getAdmin, json } from "../../auth/_auth.js";

function validId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function snapshot(db, id) {
  const client = await db.prepare(
    "SELECT id, client_name, status, backlog_hold_before FROM clients WHERE id=? LIMIT 1"
  ).bind(id).first();
  if (!client) return null;
  const counts = await db.prepare(`
    SELECT
      SUM(CASE WHEN status='scheduled' THEN 1 ELSE 0 END) AS scheduled_count,
      SUM(CASE WHEN status='publishing' THEN 1 ELSE 0 END) AS publishing_count,
      SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END) AS draft_count,
      SUM(CASE WHEN status='published' THEN 1 ELSE 0 END) AS published_count,
      SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed_count
    FROM posts WHERE client_id=?
  `).bind(id).first();
  const accounts = await db.prepare(`
    SELECT
      COUNT(*) AS total_accounts,
      SUM(CASE WHEN connection_status='connected' AND access_token_encrypted IS NOT NULL THEN 1 ELSE 0 END) AS connected_accounts
    FROM threads_accounts WHERE client_id=?
  `).bind(id).first();
  return {
    ...client,
    scheduled_count: Number(counts?.scheduled_count || 0),
    publishing_count: Number(counts?.publishing_count || 0),
    draft_count: Number(counts?.draft_count || 0),
    published_count: Number(counts?.published_count || 0),
    failed_count: Number(counts?.failed_count || 0),
    total_accounts: Number(accounts?.total_accounts || 0),
    connected_accounts: Number(accounts?.connected_accounts || 0)
  };
}

export async function onRequestGet({ request, env, params }) {
  if (!await getAdmin(request, env)) return json({ ok:false, error:"unauthorized" }, 401);
  const id = validId(params.id);
  if (!id) return json({ ok:false, error:"invalid_client_id" }, 400);
  const data = await snapshot(env.DB, id);
  return data ? json({ ok:true, data }) : json({ ok:false, error:"client_not_found" }, 404);
}

export async function onRequestPost({ request, env, params }) {
  if (!await getAdmin(request, env)) return json({ ok:false, error:"unauthorized" }, 401);
  const id = validId(params.id);
  if (!id) return json({ ok:false, error:"invalid_client_id" }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ ok:false, error:"invalid_json" }, 400); }
  const action = String(body?.action || "");
  let state = await snapshot(env.DB, id);
  if (!state) return json({ ok:false, error:"client_not_found" }, 404);
  if (state.status === "archived") return json({ ok:false, error:"client_already_archived", detail:"客戶已封存。" }, 409);

  if (action === "pause") {
    if (state.status === "active") {
      const paused = await env.DB.prepare("UPDATE clients SET status='paused',updated_at=datetime('now') WHERE id=? AND status='active' AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.client_id=clients.id AND p.status='publishing')").bind(id).run();
      if (!paused.meta?.changes) {
        const latest = await snapshot(env.DB,id);
        if (latest?.status === "active" && latest.publishing_count > 0) return json({ ok:false, error:"publishing_in_progress", publishing_count:latest.publishing_count, detail:"仍有貼文正在發布或等待人工核實。請先處理完成，再暫停客戶。" }, 409);
        return json({ ok:false, error:"client_cannot_be_paused", detail:"客戶狀態已改變，請重新整理後再試。" }, 409);
      }
    } else if (state.status !== "paused") {
      return json({ ok:false, error:"client_cannot_be_paused", detail:"目前客戶狀態不允許暫停。" }, 409);
    }
  } else if (action === "cancel_scheduled") {
    if (state.status !== "paused") return json({ ok:false, error:"pause_required", detail:"請先暫停客戶，停止新的排程發布。" }, 409);
    if (state.publishing_count > 0) return json({ ok:false, error:"publishing_in_progress", publishing_count:state.publishing_count, detail:"仍有貼文正在發布或等待人工核實。請先處理發布狀態，再取消排程。" }, 409);
    if (body.confirm_cancel !== true) return json({ ok:false, error:"explicit_confirmation_required" }, 400);
    await env.DB.prepare(`
      UPDATE posts SET status='draft', scheduled_at=NULL, media_json=NULL,
        last_error=NULL, updated_at=datetime('now')
      WHERE client_id=? AND status='scheduled'
    `).bind(id).run();
  } else if (action === "disconnect_accounts") {
    if (state.status !== "paused") return json({ ok:false, error:"pause_required", detail:"請先暫停客戶。" }, 409);
    if (state.scheduled_count > 0 || state.publishing_count > 0) return json({ ok:false, error:"posts_must_be_resolved", scheduled_count:state.scheduled_count, publishing_count:state.publishing_count, detail:"請先處理所有排程及正在發布中的貼文。" }, 409);
    if (body.confirm_disconnect !== true) return json({ ok:false, error:"explicit_confirmation_required" }, 400);
    await env.DB.prepare(`
      UPDATE threads_accounts SET threads_user_id=NULL, username=NULL,
        access_token_encrypted=NULL, token_expires_at=NULL, granted_scopes=NULL,
        connection_status='not_connected', connected_at=NULL, updated_at=datetime('now')
      WHERE client_id=?
    `).bind(id).run();
  } else if (action === "complete") {
    if (state.status !== "paused") return json({ ok:false, error:"pause_required", detail:"請先暫停客戶。" }, 409);
    if (state.scheduled_count > 0 || state.publishing_count > 0) return json({ ok:false, error:"posts_must_be_resolved", scheduled_count:state.scheduled_count, publishing_count:state.publishing_count, detail:"仍有未處理排程或正在發布中的貼文。" }, 409);
    if (state.connected_accounts > 0) return json({ ok:false, error:"accounts_still_connected", connected_accounts:state.connected_accounts, detail:"請先解除所有 Threads 帳戶連接。" }, 409);
    if (body.confirm_archive !== true) return json({ ok:false, error:"explicit_confirmation_required" }, 400);
    await env.DB.prepare("UPDATE clients SET status='archived',backlog_hold_before=NULL,updated_at=datetime('now') WHERE id=? AND status='paused'").bind(id).run();
  } else {
    return json({ ok:false, error:"invalid_offboarding_action" }, 400);
  }

  return json({ ok:true, data:await snapshot(env.DB,id) });
}
