import { getAdmin, json } from "./auth/_auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const url = new URL(request.url);
  const accountId = Number(url.searchParams.get("account_id"));
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    return json({ ok: false, error: "valid_account_id_required" }, 400);
  }
  const account = await env.DB.prepare(
    "SELECT id, username FROM threads_accounts WHERE id = ? AND connection_status = 'connected' LIMIT 1"
  ).bind(accountId).first();
  if (!account) return json({ ok: false, error: "connected_account_required" }, 404);

  const result = await env.DB.prepare(`
    SELECT p.id AS post_id, p.post_text, p.published_at, p.remote_post_id,
           s.captured_at, s.views, s.likes, s.replies, s.reposts, s.quotes, s.shares
    FROM posts p
    JOIN post_insight_snapshots s ON s.post_id = p.id
    WHERE p.threads_account_id = ? AND p.status = 'published'
    ORDER BY p.published_at DESC, s.captured_at ASC
    LIMIT 5000
  `).bind(accountId).all();

  const groups = new Map();
  for (const row of result.results || []) {
    if (!groups.has(row.post_id)) groups.set(row.post_id, {
      post_id: row.post_id, post_text: row.post_text, published_at: row.published_at,
      remote_post_id: row.remote_post_id, snapshots: []
    });
    groups.get(row.post_id).snapshots.push({
      captured_at: row.captured_at, views: row.views, likes: row.likes,
      replies: row.replies, reposts: row.reposts, quotes: row.quotes, shares: row.shares
    });
  }
  const posts = Array.from(groups.values()).map(post => {
    const first = post.snapshots[0] || null;
    const latest = post.snapshots[post.snapshots.length - 1] || null;
    const milestones = {};
    for (const [label, hours] of [["24h", 24], ["7d", 168], ["30d", 720]]) {
      const publishedValue = String(post.published_at || "");
      const publishedTime = Date.parse(publishedValue.includes("T") ? publishedValue : publishedValue.replace(" ", "T") + "Z");
      const target = publishedTime + hours * 3600000;
      const snap = post.snapshots.find(s => Date.parse(s.captured_at.replace(" ", "T") + "Z") >= target);
      milestones[label] = snap ? { captured_at: snap.captured_at, views: snap.views, likes: snap.likes, replies: snap.replies, reposts: snap.reposts, quotes: snap.quotes, shares: snap.shares } : null;
    }
    const delta = {};
    for (const key of ["views", "likes", "replies", "reposts", "quotes", "shares"]) {
      delta[key] = first && latest && first[key] != null && latest[key] != null ? latest[key] - first[key] : null;
    }
    return { ...post, first_snapshot: first, latest_snapshot: latest, delta, milestones };
  });
  return json({ ok: true, account, total_posts: posts.length, data: posts });
}
