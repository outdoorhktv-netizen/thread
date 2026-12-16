import { getAdmin, json, sha256 } from "../../auth/_auth.js";

function randomState() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  if (!env.THREADS_APP_ID || !env.THREADS_APP_SECRET || !env.THREADS_TOKEN_ENCRYPTION_KEY || !env.THREADS_REDIRECT_URI) {
    return json({ ok: false, error: "threads_oauth_not_configured" }, 503);
  }
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const clientId = Number(body?.client_id);
  if (!Number.isSafeInteger(clientId) || clientId < 1) return json({ ok: false, error: "invalid_client_id" }, 400);
  const client = await env.DB.prepare("SELECT id FROM clients WHERE id = ? AND status = 'active'").bind(clientId).first();
  if (!client) return json({ ok: false, error: "active_client_not_found" }, 404);

  let redirect;
  try {
    redirect = new URL(env.THREADS_REDIRECT_URI);
    if (redirect.protocol !== "https:" || redirect.pathname !== "/api/accounts/oauth/callback" || redirect.search || redirect.hash) {
      return json({ ok: false, error: "invalid_redirect_uri_configuration" }, 500);
    }
  } catch { return json({ ok: false, error: "invalid_redirect_uri_configuration" }, 500); }

  const scopes = String(env.THREADS_SCOPES || "threads_basic").split(/[ ,]+/).filter(Boolean);
  const allowed = new Set(["threads_basic", "threads_content_publish", "threads_read_replies", "threads_manage_replies", "threads_manage_insights"]);
  if (!scopes.length || scopes.some(scope => !allowed.has(scope)) || !scopes.includes("threads_basic")) {
    return json({ ok: false, error: "invalid_threads_scopes_configuration" }, 500);
  }

  const state = randomState();
  const stateHash = await sha256(state);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().slice(0, 19).replace("T", " ");
  await env.DB.prepare("INSERT INTO threads_oauth_states (state_hash, admin_user_id, client_id, expires_at) VALUES (?, ?, ?, ?)")
    .bind(stateHash, admin.id, clientId, expiresAt).run();

  const authorize = new URL("https://threads.com/oauth/authorize");
  authorize.searchParams.set("client_id", env.THREADS_APP_ID);
  authorize.searchParams.set("redirect_uri", redirect.toString());
  authorize.searchParams.set("scope", scopes.join(","));
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("state", state);
  return json({ ok: true, authorization_url: authorize.toString() });
}
