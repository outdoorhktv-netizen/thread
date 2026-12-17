import { getAdmin, json } from "../auth/_auth.js";
import { decryptThreadsToken } from "./accounts/_crypto.js";

const METRICS = ["views", "likes", "replies", "reposts", "quotes", "shares"];

function hasInsightsScope(value) {
  return String(value || "").split(/[ ,]+/).includes("threads_manage_insights");
}

function metricValue(item) {
  const value = item?.values?.[0]?.value ?? item?.total_value?.value ?? 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(request.url);
  const accountId = Number(url.searchParams.get("account_id"));
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    return json({ ok: false, error: "valid_account_id_required" }, 400);
  }

  const account = await env.DB.prepare(`
    SELECT id, client_id, username, threads_user_id, access_token_encrypted,
           granted_scopes, connection_status
    FROM threads_accounts WHERE id = ? LIMIT 1
  `).bind(accountId).first();

  if (!account || account.connection_status !== "connected" || !account.access_token_encrypted) {
    return json({ ok: false, error: "connected_account_required" }, 400);
  }
  if (!hasInsightsScope(account.granted_scopes)) {
    return json({ ok: false, error: "insights_permission_required" }, 403);
  }

  let token;
  try { token = await decryptThreadsToken(account.access_token_encrypted, env); }
  catch { return json({ ok: false, error: "token_decryption_failed" }, 500); }

  const postsResult = await env.DB.prepare(`
    SELECT id, post_text, remote_post_id, published_at
    FROM posts
    WHERE threads_account_id = ? AND status = 'published'
      AND remote_post_id IS NOT NULL
    ORDER BY published_at DESC, id DESC
    LIMIT 50
  `).bind(accountId).all();

  const posts = [];
  let unavailable = 0;
  for (const post of postsResult.results || []) {
    const insightUrl = new URL(`https://graph.threads.com/v1.0/${encodeURIComponent(post.remote_post_id)}/insights`);
    insightUrl.searchParams.set("metric", METRICS.join(","));
    insightUrl.searchParams.set("access_token", token);
    try {
      const response = await fetch(insightUrl.toString(), { method: "GET" });
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload?.data)) {
        unavailable++;
        posts.push({ id: post.id, post_text: post.post_text, remote_post_id: post.remote_post_id,
          published_at: post.published_at, metrics: null,
          error: payload?.error?.message || "Meta 暫時未能提供這篇貼文的成效。" });
        continue;
      }
      const metrics = Object.fromEntries(METRICS.map(name => {
        const item = payload.data.find(entry => entry.name === name);
        return [name, item ? metricValue(item) : null];
      }));
      posts.push({ id: post.id, post_text: post.post_text, remote_post_id: post.remote_post_id,
        published_at: post.published_at, metrics, error: null });
    } catch {
      unavailable++;
      posts.push({ id: post.id, post_text: post.post_text, remote_post_id: post.remote_post_id,
        published_at: post.published_at, metrics: null, error: "無法連接 Meta Insights API。" });
    }
  }

  const totals = Object.fromEntries(METRICS.map(name => [
    name, posts.reduce((sum, post) => sum + (post.metrics?.[name] || 0), 0)
  ]));
  return json({ ok: true, account: { id: account.id, username: account.username },
    total_posts: posts.length, unavailable_posts: unavailable, totals, data: posts });
}
