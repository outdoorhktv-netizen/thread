import { getAdmin, json } from "../auth/_auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const [clients, brands, totals] = await Promise.all([
    env.DB.prepare(`
      SELECT c.id, c.client_name, c.company_name, c.status,
        (SELECT COUNT(*) FROM brands b WHERE b.client_id = c.id AND b.status = 'active') AS brand_count,
        (SELECT COUNT(*) FROM threads_accounts a WHERE a.client_id = c.id AND a.connection_status = 'connected') AS connected_accounts,
        (SELECT COUNT(*) FROM posts p WHERE p.client_id = c.id AND p.status = 'published') AS published_posts
      FROM clients c
      ORDER BY CASE c.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END,
        c.client_name COLLATE NOCASE
      LIMIT 200
    `).all(),
    env.DB.prepare(`
      SELECT b.id, b.brand_name, b.industry, b.status, c.client_name,
        COUNT(DISTINCT CASE WHEN a.connection_status = 'connected' THEN a.id END) AS connected_accounts,
        COUNT(DISTINCT CASE WHEN p.status = 'published' THEN p.id END) AS published_posts,
        COALESCE(SUM(s.views), 0) AS views,
        COALESCE(SUM(s.likes), 0) AS likes,
        COALESCE(SUM(s.replies), 0) AS replies,
        COALESCE(SUM(s.reposts), 0) AS reposts,
        COALESCE(SUM(s.quotes), 0) AS quotes,
        COALESCE(SUM(s.shares), 0) AS shares
      FROM brands b
      JOIN clients c ON c.id = b.client_id
      LEFT JOIN threads_accounts a ON a.brand_id = b.id
      LEFT JOIN posts p ON p.threads_account_id = a.id
        AND p.status = 'published' AND p.remote_post_id IS NOT NULL
        AND COALESCE(p.media_json, '') NOT LIKE '%REPOST_FACADE%'
      LEFT JOIN post_insight_snapshots s ON s.post_id = p.id
        AND s.captured_at = (
          SELECT MAX(s2.captured_at) FROM post_insight_snapshots s2 WHERE s2.post_id = p.id
        )
      GROUP BY b.id
      ORDER BY views DESC, b.brand_name COLLATE NOCASE
      LIMIT 200
    `).all(),
    env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM clients) AS clients,
        (SELECT COUNT(*) FROM clients WHERE status = 'active') AS active_clients,
        (SELECT COUNT(*) FROM brands WHERE status = 'active') AS active_brands,
        (SELECT COUNT(*) FROM threads_accounts WHERE connection_status = 'connected') AS connected_accounts,
        (SELECT COUNT(*) FROM posts WHERE status = 'published') AS published_posts,
        (SELECT COUNT(*) FROM posts WHERE status = 'scheduled') AS scheduled_posts,
        (SELECT COUNT(*) FROM post_insight_snapshots) AS snapshot_records
    `).first()
  ]);

  return json({
    ok: true,
    generated_at: new Date().toISOString(),
    summary: totals || {},
    clients: clients.results || [],
    brands: brands.results || []
  });
}
