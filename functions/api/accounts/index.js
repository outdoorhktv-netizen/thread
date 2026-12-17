import { getAdmin, json } from "../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id");
  const values = [];
  let where = "";
  if (clientId) {
    const id = positiveId(clientId);
    if (!id) return json({ ok: false, error: "invalid_client_id" }, 400);
    where = "WHERE a.client_id = ?";
    values.push(id);
  }

  const result = await env.DB.prepare(`
    SELECT a.id, a.client_id, c.client_name, a.threads_user_id, a.username,
           a.token_expires_at, a.granted_scopes, a.connection_status,
           a.connected_at, a.brand_id, b.brand_name, a.created_at, a.updated_at
    FROM threads_accounts a
    JOIN clients c ON c.id = a.client_id
    LEFT JOIN brands b ON b.id = a.brand_id
    ${where}
    ORDER BY c.client_name COLLATE NOCASE, a.updated_at DESC, a.id DESC
    LIMIT 300
  `).bind(...values).all();

  return json({ ok: true, total: result.results.length, data: result.results });
}
