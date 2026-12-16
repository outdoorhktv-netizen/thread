const COOKIE_NAME = "threads_desk_session";
const SESSION_DAYS = 7;

export function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function readCookie(request, name = COOKIE_NAME) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

export function sessionCookie(token, maxAge = SESSION_DAYS * 86400) {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

export async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toBase64Url(new Uint8Array(digest));
}

function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return `pbkdf2_sha256$100000$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, rounds, saltText, expected] = String(stored || "").split("$");
  if (scheme !== "pbkdf2_sha256" || rounds !== "100000" || !saltText || !expected) return false;
  const salt = Uint8Array.from(atob(saltText.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - saltText.length % 4) % 4)), c => c.charCodeAt(0));
  const actual = await hashPassword(password, salt);
  return actual.split("$")[3] === expected;
}

export async function createSession(request, env, adminId) {
  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString().slice(0, 19).replace("T", " ");
  await env.DB.prepare("INSERT INTO admin_sessions (admin_user_id, token_hash, expires_at) VALUES (?, ?, ?)")
    .bind(adminId, tokenHash, expiresAt).run();
  return sessionCookie(token);
}

export async function getAdmin(request, env) {
  if (!env.DB) return null;
  const token = readCookie(request);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(`
    SELECT u.id, u.email, u.display_name
    FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_user_id
    WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND u.is_active = 1
    LIMIT 1
  `).bind(tokenHash).first();
  if (row) {
    await env.DB.prepare("UPDATE admin_sessions SET last_seen_at = datetime('now') WHERE token_hash = ?").bind(tokenHash).run();
  }
  return row || null;
}

export function clearSessionCookie() {
  return sessionCookie("", 0);
}
