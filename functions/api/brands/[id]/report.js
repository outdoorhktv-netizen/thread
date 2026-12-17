import { getAdmin, json } from "../../../auth/_auth.js";
import { decryptThreadsToken } from "../../accounts/_crypto.js";

const METRICS = ["views", "likes", "replies", "reposts", "quotes", "shares"];
const hasScope = value => String(value || "").split(/[ ,]+/).includes("threads_manage_insights");
const metricValue = item => {
  const value = item?.values?.[0]?.value ?? item?.total_value?.value ?? 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

export async function onRequestGet({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const brandId = Number(params?.id);
  if (!Number.isSafeInteger(brandId) || brandId <= 0) return json({ ok: false, error: "invalid_brand_id" }, 400);

  const brand = await env.DB.prepare(\`
    SELECT b.id, b.client_id, b.brand_name, b.industry, b.preferred_language, c.client_name
    FROM brands b JOIN clients c ON c.id = b.client_id WHERE b.id = ? LIMIT 1
  \`).bind(brandId).first();
  if (!brand) return json({ ok: false, error: "brand_not_found" }, 404);

  const accountResult = await env.DB.prepare(\`
    SELECT id, username, access_token_encrypted, granted_scopes, connection_status
    FROM threads_accounts WHERE brand_id = ? ORDER BY id LIMIT 10
  \`).bind(brandId).all();

  const accounts = [];
  const allPosts = [];
  const accountErrors = [];
  for (const account of accountResult.results || []) {
    if (account.connection_status !== "connected" || !account.access_token_encrypted) {
      accountErrors.push({ username: account.username, error: "帳戶未連接。" });
      continue;
    }
    if (!hasScope(account.granted_scopes)) {
      accountErrors.push({ username: account.username, error: "未授予 Insights 權限。" });
      continue;
    }
    let token;
    try { token = await decryptThreadsToken(account.access_token_encrypted, env); }
    catch {
      accountErrors.push({ username: account.username, error: "Token 解密失敗，請重新連接帳戶。" });
      continue;
    }

    const local = await env.DB.prepare(\`
      SELECT id, post_text, remote_post_id, published_at
      FROM posts
      WHERE threads_account_id = ? AND status = 'published'
        AND remote_post_id IS NOT NULL
        AND COALESCE(media_json, '') NOT LIKE '%REPOST_FACADE%'
      ORDER BY published_at DESC, id DESC LIMIT 50
    \`).bind(account.id).all();

    let accountSuccess = 0;
    for (const post of local.results || []) {
      const url = new URL("https://graph.threads.com/v1.0/" + encodeURIComponent(post.remote_post_id) + "/insights");
      url.searchParams.set("metric", METRICS.join(","));
      url.searchParams.set("access_token", token);
      try {
        const response = await fetch(url.toString());
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload?.data)) continue;
        const metrics = Object.fromEntries(METRICS.map(name => {
          const item = payload.data.find(entry => entry.name === name);
          return [name, item ? metricValue(item) : null];
        }));
        allPosts.push({ id: post.id, username: account.username, post_text: post.post_text,
          remote_post_id: post.remote_post_id, published_at: post.published_at, metrics });
        accountSuccess++;
      } catch {
        // An unavailable post does not prevent other posts from appearing in the report.
      }
    }
    accounts.push({ id: account.id, username: account.username,
      posts_checked: (local.results || []).length, posts_with_insights: accountSuccess });
  }

  const totals = Object.fromEntries(METRICS.map(name => [
    name, allPosts.reduce((sum, post) => sum + (post.metrics[name] || 0), 0)
  ]));
  const leaderboard = [...allPosts].sort((a, b) => (b.metrics.views || 0) - (a.metrics.views || 0)).slice(0, 10);
  return json({ ok: true, brand, accounts, account_errors: accountErrors,
    total_posts_checked: accounts.reduce((sum, account) => sum + account.posts_checked, 0),
    posts_with_insights: allPosts.length, totals, leaderboard, data: allPosts });
}