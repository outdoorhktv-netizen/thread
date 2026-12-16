import { json } from "./_auth.js";

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ ok: false, error: "Database unavailable" }, 503);
  const row = await env.DB.prepare("SELECT COUNT(*) AS total FROM admin_users").first();
  return json({ ok: true, setup_required: Number(row?.total || 0) === 0 });
}
