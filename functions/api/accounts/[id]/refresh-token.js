import { getAdmin, json } from "../../auth/_auth.js";
import { decryptThreadsToken, encryptThreadsToken } from "../_crypto.js";

async function readJson(response) {
  try { return await response.json(); } catch { return {}; }
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return json({ ok: false, error: "invalid_account_id" }, 400);
  }

  if (!env.THREADS_TOKEN_ENCRYPTION_KEY) {
    return json({ ok: false, error: "token_encryption_not_configured" }, 500);
  }

  const account = await env.DB.prepare(`
    SELECT id, username, access_token_encrypted, token_expires_at, connection_status
    FROM threads_accounts WHERE id = ? LIMIT 1
  `).bind(id).first();

  if (!account) return json({ ok: false, error: "account_not_found" }, 404);
  if (account.connection_status !== "connected" || !account.access_token_encrypted) {
    return json({ ok: false, error: "account_not_connected" }, 409);
  }

  const expiresAt = Date.parse(String(account.token_expires_at || "").replace(" ", "T") + "Z");
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return json({ ok: false, error: "token_expired_reconnect_required" }, 409);
  }

  try {
    const currentToken = await decryptThreadsToken(account.access_token_encrypted, env);
    const refreshUrl = new URL("https://graph.threads.com/refresh_access_token");
    refreshUrl.searchParams.set("grant_type", "th_refresh_token");
    refreshUrl.searchParams.set("access_token", currentToken);

    const response = await fetch(refreshUrl.toString(), { method: "GET" });
    const data = await readJson(response);
    if (!response.ok || !data.access_token || !Number.isFinite(Number(data.expires_in)) || Number(data.expires_in) <= 0) {
      const metaMessage = data?.error?.message;
      return json({
        ok: false,
        error: "token_refresh_failed",
        message: typeof metaMessage === "string" ? metaMessage.slice(0, 240) : "Meta 未能更新 Token。若 Token 已過期，請重新連接帳戶。"
      }, 502);
    }

    const encryptedToken = await encryptThreadsToken(data.access_token, env);
    const nextExpiry = new Date(Date.now() + Number(data.expires_in) * 1000)
      .toISOString().slice(0, 19).replace("T", " ");

    await env.DB.prepare(`
      UPDATE threads_accounts
      SET access_token_encrypted = ?, token_expires_at = ?,
          connection_status = 'connected', updated_at = datetime('now')
      WHERE id = ? AND connection_status = 'connected'
    `).bind(encryptedToken, nextExpiry, id).run();

    return json({ ok: true, username: account.username, token_expires_at: nextExpiry });
  } catch {
    return json({ ok: false, error: "token_refresh_failed", message: "更新失敗。請稍後重試，或重新連接 Threads 帳戶。" }, 502);
  }
}
