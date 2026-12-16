import { clearSessionCookie, getAdmin, json, readCookie, sha256 } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  const token = readCookie(request);
  if (token && env.DB) {
    const tokenHash = await sha256(token);
    await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}
