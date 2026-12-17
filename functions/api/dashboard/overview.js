import { getAdmin, json } from "../auth/_auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const [summary, upcoming, attention] = await Promise.all([
    env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM clients WHERE status = 'active') AS active_clients,
        (SELECT COUNT(*) FROM threads_accounts WHERE connection_status = 'connected') AS connected_accounts,
        (SELECT COUNT(*) FROM posts WHERE status = 'draft') AS draft_posts,
        (SELECT COUNT(*) FROM posts WHERE status = 'scheduled'
          AND datetime(scheduled_at) >= datetime('now')
          AND datetime(scheduled_at) < datetime('now', '+24 hours')) AS scheduled_next_24h,
        (SELECT COUNT(*) FROM posts WHERE status = 'failed'
          OR (status = 'publishing' AND datetime(updated_at) <= datetime('now', '-15 minutes'))) AS attention_required,
        (SELECT COUNT(*) FROM posts p JOIN clients c ON c.id = p.client_id
          WHERE p.status = 'scheduled'
          AND (c.status <> 'active' OR (c.backlog_hold_before IS NOT NULL
            AND datetime(p.scheduled_at) <= datetime(c.backlog_hold_before)))) AS held_scheduled,
        (SELECT COUNT(*) FROM threads_accounts
          WHERE connection_status = 'connected' AND token_expires_at IS NOT NULL
          AND datetime(token_expires_at) <= datetime('now', '+14 days')) AS tokens_expiring_14d
    `).first(),
    env.DB.prepare(`
      SELECT p.id, p.client_id, c.client_name, c.status AS client_status,
        c.backlog_hold_before, a.username, p.post_text, p.scheduled_at
      FROM posts p
      JOIN clients c ON c.id = p.client_id
      LEFT JOIN threads_accounts a ON a.id = p.threads_account_id
      WHERE p.status = 'scheduled'
        AND datetime(p.scheduled_at) >= datetime('now')
        AND datetime(p.scheduled_at) < datetime('now', '+24 hours')
      ORDER BY datetime(p.scheduled_at) ASC, p.id ASC
      LIMIT 8
    `).all(),
    env.DB.prepare(`
      SELECT p.id, p.client_id, c.client_name, a.username, p.post_text,
        p.status, p.last_error, p.updated_at,
        CASE
          WHEN p.status = 'failed' THEN '發布失敗'
          WHEN p.status = 'publishing' THEN '發布結果待人工確認'
          ELSE '需要處理'
        END AS attention_label
      FROM posts p
      JOIN clients c ON c.id = p.client_id
      LEFT JOIN threads_accounts a ON a.id = p.threads_account_id
      WHERE p.status = 'failed'
        OR (p.status = 'publishing' AND datetime(p.updated_at) <= datetime('now', '-15 minutes'))
      ORDER BY CASE p.status WHEN 'publishing' THEN 0 ELSE 1 END,
        datetime(p.updated_at) ASC, p.id ASC
      LIMIT 8
    `).all()
  ]);

  const scheduled = upcoming.results || [];
  return json({
    ok: true,
    generated_at: new Date().toISOString(),
    summary: summary || {},
    upcoming: scheduled.map(row => ({
      ...row,
      held: row.client_status !== "active" ||
        Boolean(row.backlog_hold_before && Date.parse(String(row.scheduled_at || "").replace(" ", "T") + "Z") <=
          Date.parse(String(row.backlog_hold_before).replace(" ", "T") + "Z"))
    })),
    attention: attention.results || []
  });
}
