import { createSession, json, verifyPassword } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: "Database unavailable" }, 503);
    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!email || !password) return json({ ok: false, error: "請輸入電郵及密碼。" }, 400);
    const recent = await env.DB.prepare(`
      SELECT COUNT(*) AS total FROM admin_login_attempts
      WHERE email = ? AND success = 0 AND attempted_at > datetime('now', '-15 minutes')
    `).bind(email).first();
    if (Number(recent?.total || 0) >= 5) return json({ ok: false, error: "登入嘗試次數過多，請 15 分鐘後再試。" }, 429);
    const admin = await env.DB.prepare("SELECT id, email, display_name, password_hash FROM admin_users WHERE email = ? COLLATE NOCASE AND is_active = 1").bind(email).first();
    const valid = admin ? await verifyPassword(password, admin.password_hash) : false;
    await env.DB.prepare("INSERT INTO admin_login_attempts (email, success) VALUES (?, ?)").bind(email, valid ? 1 : 0).run();
    if (!valid) return json({ ok: false, error: "電郵或密碼不正確。" }, 401);
    await env.DB.prepare("UPDATE admin_users SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").bind(admin.id).run();
    const cookie = await createSession(request, env, admin.id);
    return json({ ok: true, admin: { id: admin.id, email: admin.email, display_name: admin.display_name } }, 200, { "Set-Cookie": cookie });
  } catch (error) {
    return json({ ok: false, error: "登入服務暫時無法使用，請稍後再試。" }, 500);
  }
}
