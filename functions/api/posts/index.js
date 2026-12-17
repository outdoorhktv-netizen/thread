import { getAdmin, json } from "../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id");
  const status = url.searchParams.get("status");
  const values = [];
  const where = [];
  if (clientId) {
    const id = positiveId(clientId);
    if (!id) return json({ ok: false, error: "invalid_client_id" }, 400);
    where.push("p.client_id = ?");
    values.push(id);
  }
  if (status) {
    if (!["draft", "scheduled", "publishing", "published", "failed", "cancelled"].includes(status)) {
      return json({ ok: false, error: "invalid_status" }, 400);
    }
    where.push("p.status = ?");
    values.push(status);
  }
  const result = await env.DB.prepare(`
    SELECT p.id, p.client_id, c.client_name, c.status AS client_status,
           c.backlog_hold_before, p.threads_account_id,
           a.username, p.post_text, p.status, p.scheduled_at, p.published_at,
           p.remote_post_id, p.media_json, p.last_error, p.created_at, p.updated_at
    FROM posts p
    JOIN clients c ON c.id = p.client_id
    LEFT JOIN threads_accounts a ON a.id = p.threads_account_id
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY CASE p.status WHEN 'draft' THEN 0 WHEN 'failed' THEN 1 WHEN 'scheduled' THEN 2 ELSE 3 END,
             p.updated_at DESC, p.id DESC
    LIMIT 200
  `).bind(...values).all();

  const now = Date.now();
  const data = (result.results || []).map(row => {
    let container = null;
    try { container = row.media_json ? JSON.parse(row.media_json) : null; } catch {}
    const created = container?.container_created_at ? Date.parse(container.container_created_at) : NaN;
    return {
      id: row.id, client_id: row.client_id, client_name: row.client_name,
      client_status: row.client_status,
      backlog_hold_before: row.backlog_hold_before,
      backlog_held: row.status === "scheduled" && row.client_status === "active" && Boolean(row.backlog_hold_before) && String(row.scheduled_at || "") <= String(row.backlog_hold_before),
      client_paused: row.client_status === "paused",
      client_archived: row.client_status === "archived",
      threads_account_id: row.threads_account_id, username: row.username,
      post_text: row.post_text, status: row.status, scheduled_at: row.scheduled_at,
      published_at: row.published_at, remote_post_id: row.remote_post_id,
      has_publish_container: Boolean(container?.container_id),
      container_ready: Number.isFinite(created) && now - created >= 30000,
      container_ready_at: Number.isFinite(created) ? new Date(created + 30000).toISOString() : null,
      last_error: row.last_error, created_at: row.created_at, updated_at: row.updated_at,
      publish_recovery_required: row.status === "publishing" && Number.isFinite(Date.parse(String(row.updated_at || "").replace(" ", "T") + "Z")) && Date.now() - Date.parse(String(row.updated_at || "").replace(" ", "T") + "Z") >= 15 * 60 * 1000
    };
  });
  return json({ ok: true, total: data.length, data });
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const clientId = positiveId(body.client_id);
  const accountId = positiveId(body.threads_account_id);
  const postText = String(body.post_text || "").trim();
  if (!clientId || !accountId) return json({ ok: false, error: "client_and_account_required" }, 400);
  if (!postText) return json({ ok: false, error: "post_text_required" }, 400);
  if (new TextEncoder().encode(postText).length > 500) return json({ ok: false, error: "post_text_too_long" }, 400);

  const account = await env.DB.prepare(`
    SELECT a.id FROM threads_accounts a
    JOIN clients c ON c.id = a.client_id
    WHERE a.id = ? AND a.client_id = ? AND a.connection_status = 'connected'
      AND a.access_token_encrypted IS NOT NULL AND c.status = 'active'
    LIMIT 1
  `).bind(accountId, clientId).first();
  if (!account) return json({ ok: false, error: "connected_account_required" }, 400);

  const result = await env.DB.prepare(`
    INSERT INTO posts (client_id, threads_account_id, post_text, status)
    VALUES (?, ?, ?, 'draft')
  `).bind(clientId, accountId, postText).run();
  return json({ ok: true, id: result.meta?.last_row_id, status: "draft" }, 201);
}
