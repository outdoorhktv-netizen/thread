import { getAdmin, json } from "../../auth/_auth.js";

export async function onRequestPost(context) {
  const admin = await getAdmin(context.request, context.env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const id = Number(context.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return json({ ok: false, error: "invalid_account_id" }, 400);
  }

  const result = await context.env.DB.prepare(`
    UPDATE threads_accounts
    SET threads_user_id = NULL,
        username = NULL,
        access_token_encrypted = NULL,
        token_expires_at = NULL,
        granted_scopes = NULL,
        connection_status = 'not_connected',
        connected_at = NULL,
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(id).run();

  if (!result.meta.changes) {
    return json({ ok: false, error: "account_not_found" }, 404);
  }

  return json({ ok: true, message: "account_disconnected" });
}
