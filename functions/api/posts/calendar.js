import { getAdmin, json } from "../auth/_auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(request.url);
  const month = url.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return json({ ok: false, error: "invalid_month" }, 400);
  }

  const start = `${month}-01 00:00:00`;
  const [year, monthNumber] = month.split("-").map(Number);
  const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10) + " 00:00:00";

  const result = await env.DB.prepare(`
    SELECT p.id, p.client_id, c.client_name, p.threads_account_id,
           a.username, p.post_text, p.status, p.scheduled_at,
           p.published_at, p.last_error, p.updated_at,
           CASE
             WHEN p.status = 'scheduled' THEN p.scheduled_at
             WHEN p.status = 'published' THEN p.published_at
             ELSE p.updated_at
           END AS event_at
    FROM posts p
    JOIN clients c ON c.id = p.client_id
    LEFT JOIN threads_accounts a ON a.id = p.threads_account_id
    WHERE (
      (p.status = 'scheduled' AND p.scheduled_at >= ? AND p.scheduled_at < ?)
      OR (p.status = 'published' AND p.published_at >= ? AND p.published_at < ?)
      OR (p.status = 'failed' AND p.updated_at >= ? AND p.updated_at < ?)
      OR (p.status = 'publishing' AND p.updated_at >= ? AND p.updated_at < ?)
    )
    ORDER BY event_at ASC, p.id ASC
    LIMIT 500
  `).bind(start, nextMonth, start, nextMonth, start, nextMonth, start, nextMonth).all();

  return json({
    ok: true,
    month,
    total: (result.results || []).length,
    data: (result.results || []).map(row => ({
      id: row.id,
      client_id: row.client_id,
      client_name: row.client_name,
      threads_account_id: row.threads_account_id,
      username: row.username,
      post_text: row.post_text,
      status: row.status,
      scheduled_at: row.scheduled_at,
      published_at: row.published_at,
      event_at: row.event_at,
      last_error: row.last_error
    }))
  });
}
