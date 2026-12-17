import { getAdmin, json } from "../../auth/_auth.js";

export async function onRequestPost(context) {
  const admin = await getAdmin(context.request, context.env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const id = Number(context.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return json({ ok: false, error: "invalid_account_id" }, 400);
  }

  let body = {};
  try {
    if (context.request.headers.get("content-type")?.includes("application/json")) {
      body = await context.request.json();
    }
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  // Keep the account connected until the admin explicitly confirms that
  // future scheduled posts associated with this account may be interrupted.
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
      AND (
        ? = 1 OR NOT EXISTS (
          SELECT 1 FROM posts
          WHERE posts.threads_account_id = threads_accounts.id
            AND posts.status = 'scheduled'
            AND posts.scheduled_at > datetime('now')
        )
      )
  `).bind(id, body.confirm_pending === true ? 1 : 0).run();

  if (!result.meta.changes) {
    const account = await context.env.DB.prepare(
      "SELECT id FROM threads_accounts WHERE id = ? LIMIT 1"
    ).bind(id).first();
    if (!account) return json({ ok: false, error: "account_not_found" }, 404);

    const pending = await context.env.DB.prepare(`
      SELECT COUNT(*) AS total
      FROM posts
      WHERE threads_account_id = ?
        AND status = 'scheduled'
        AND scheduled_at > datetime('now')
    `).bind(id).first();

    if (Number(pending?.total || 0) > 0) {
      return json({
        ok: false,
        error: "pending_scheduled_posts",
        pending_count: Number(pending.total),
        message: "此帳戶仍有待發布的排程貼文。請確認後再解除連接。"
      }, 409);
    }
    return json({ ok: false, error: "account_not_found" }, 404);
  }

  return json({ ok: true, message: "account_disconnected" });
}
