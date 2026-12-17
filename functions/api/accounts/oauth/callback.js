import { json, sha256 } from "../../auth/_auth.js";
import { encryptThreadsToken } from "../_crypto.js";

const GRAPH = "https://graph.threads.com/v1.0";

function redirectToAccounts(request, status) {
  const url = new URL("/connect-complete.html", request.url);
  url.searchParams.set("oauth", status);
  return Response.redirect(url, 303);
}

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if (url.searchParams.has("error")) return redirectToAccounts(request, "cancelled");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || code.length > 4096 || state.length > 256) return redirectToAccounts(request, "invalid_callback");
  if (!env.THREADS_APP_ID || !env.THREADS_APP_SECRET || !env.THREADS_TOKEN_ENCRYPTION_KEY || !env.THREADS_REDIRECT_URI) {
    return redirectToAccounts(request, "not_configured");
  }

  const stateHash = await sha256(state);
  const pending = await env.DB.prepare("SELECT id, admin_user_id, client_id FROM threads_oauth_states WHERE state_hash = ? AND expires_at > datetime('now') LIMIT 1")
    .bind(stateHash).first();
  if (!pending) return redirectToAccounts(request, "state_expired");
  // Consume the one-time state before exchanging the single-use authorization code.
  await env.DB.prepare("DELETE FROM threads_oauth_states WHERE id = ?").bind(pending.id).run();

  try {
    const shortUrl = new URL("https://graph.threads.com/oauth/access_token");
    shortUrl.searchParams.set("client_id", env.THREADS_APP_ID);
    shortUrl.searchParams.set("client_secret", env.THREADS_APP_SECRET);
    shortUrl.searchParams.set("grant_type", "authorization_code");
    shortUrl.searchParams.set("redirect_uri", env.THREADS_REDIRECT_URI);
    shortUrl.searchParams.set("code", code);
    const shortResponse = await fetch(shortUrl.toString(), { method: "POST" });
    const shortData = await readJson(shortResponse);
    if (!shortResponse.ok || !shortData.access_token) return redirectToAccounts(request, "token_exchange_failed");

    const longUrl = new URL("https://graph.threads.com/access_token");
    longUrl.searchParams.set("grant_type", "th_exchange_token");
    longUrl.searchParams.set("client_secret", env.THREADS_APP_SECRET);
    longUrl.searchParams.set("access_token", shortData.access_token);
    const longResponse = await fetch(longUrl.toString(), { method: "GET" });
    const longData = await readJson(longResponse);
    if (!longResponse.ok || !longData.access_token) return redirectToAccounts(request, "long_token_exchange_failed");

    // Verify the permissions actually granted by Meta. Do not infer grants from THREADS_SCOPES.
    // The current account is a Threads tester, so its user token can inspect itself.
    const debugUrl = new URL(GRAPH + "/debug_token");
    debugUrl.searchParams.set("input_token", longData.access_token);
    debugUrl.searchParams.set("access_token", longData.access_token);
    const debugResponse = await fetch(debugUrl.toString(), { method: "GET" });
    const debugData = await readJson(debugResponse);
    const actualScopes = debugData?.data?.scopes;
    if (!debugResponse.ok || !Array.isArray(actualScopes)) {
      return redirectToAccounts(request, "permission_check_failed");
    }
    const grantedScopes = actualScopes.filter(scope => typeof scope === "string");
    if (!grantedScopes.includes("threads_basic")) {
      return redirectToAccounts(request, "basic_permission_missing");
    }

    const profileUrl = new URL(GRAPH + "/me");
    profileUrl.searchParams.set("fields", "id,username");
    profileUrl.searchParams.set("access_token", longData.access_token);
    const profileResponse = await fetch(profileUrl.toString(), { method: "GET" });
    const profile = await readJson(profileResponse);
    if (!profileResponse.ok || !profile.id || !profile.username) return redirectToAccounts(request, "profile_lookup_failed");

    const encryptedToken = await encryptThreadsToken(longData.access_token, env);
    const expiresIn = Number(longData.expires_in) || 5184000;
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString().slice(0, 19).replace("T", " ");
    const scopes = grantedScopes.join(",");

    await env.DB.prepare("INSERT INTO threads_accounts (client_id, threads_user_id, username, access_token_encrypted, token_expires_at, granted_scopes, connection_status, connected_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'connected', datetime('now'), datetime('now')) ON CONFLICT(threads_user_id) DO UPDATE SET client_id = excluded.client_id, username = excluded.username, access_token_encrypted = excluded.access_token_encrypted, token_expires_at = excluded.token_expires_at, granted_scopes = excluded.granted_scopes, brand_id = CASE WHEN threads_accounts.client_id <> excluded.client_id THEN NULL ELSE threads_accounts.brand_id END, connection_status = 'connected', connected_at = datetime('now'), updated_at = datetime('now')")
      .bind(pending.client_id, String(profile.id), String(profile.username), encryptedToken, expiresAt, scopes).run();

    return redirectToAccounts(request, scopes.split(",").includes("threads_content_publish") ? "connected" : "connected_basic_only");
  } catch {
    return redirectToAccounts(request, "connection_failed");
  }
}
