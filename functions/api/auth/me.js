import { getAdmin, json } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, authenticated: false }, 401);
  return json({ ok: true, authenticated: true, admin });
}
