import { createSession, hashPassword, json } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) return json({ ok: false, error: "Database unavailable" }, 503);
    if (!env.ADMIN_SETUP_KEY || env.ADMIN_SETUP_KEY.length < 24) {
      return json({ ok: false, error: "管理員初始化密鑰尚未正確設定（至少 24 個字元）。" }, 503);
    }
    const body = await request.json();
    const setupKey = String(body.setup_key || "");
    const email = String(body.email || "").trim().toLowerCase();
    const displayName = String(body.display_name || "").trim();
    const password = String(body.password || "");
    if (setupKey !== env.ADMIN_SETUP_KEY) return json({ ok: false, error: "初始化密鑰不正確。" }, 403);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: "請輸入有效電郵地址。" }, 400);
    if (!displayName || displayName.length > 80) return json({ ok: false, error: "請輸入管理員名稱。" }, 400);
    if (password.length < 12 || password.length > 128) return json({ ok: false, error: "密碼必須為 12 至 128 個字元。" }, 400);
    const existing = await env.DB.prepare("SELECT id FROM admin_users LIMIT 1").first();
    if (existing) return json({ ok: false, error: "管理員已初始化，不能再次註冊。" }, 409);
    const passwordHash = await hashPassword(password);
    const inserted = await env.DB.prepare(`
      INSERT INTO admin_users (email, display_name, password_hash)
      SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admin_users)
    `).bind(email, displayName, passwordHash).run();
    if (!inserted.meta?.changes) return json({ ok: false, error: "管理員已初始化，不能再次註冊。" }, 409);
    const admin = await env.DB.prepare("SELECT id, email, display_name FROM admin_users WHERE email = ?").bind(email).first();
    const cookie = await createSession(request, env, admin.id);
    return json({ ok: true, admin }, 201, { "Set-Cookie": cookie });
  } catch (error) {
    return json({ ok: false, error: "初始化失敗，請檢查資料庫設定。" }, 500);
  }
}
