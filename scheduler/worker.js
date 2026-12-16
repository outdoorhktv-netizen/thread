import { decryptThreadsToken } from "../functions/api/accounts/_crypto.js";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

async function processDue(env) {
  const due = await env.DB.prepare(`
    SELECT p.id, p.post_text, p.media_json, p.scheduled_at,
           a.threads_user_id, a.access_token_encrypted, a.granted_scopes, a.connection_status
    FROM posts p
    JOIN threads_accounts a ON a.id = p.threads_account_id AND a.client_id = p.client_id
    WHERE p.status = 'scheduled' AND p.scheduled_at <= datetime('now')
    ORDER BY p.scheduled_at ASC LIMIT 10
  `).all();

  for (const row of due.results || []) {
    const claim = await env.DB.prepare(`
      UPDATE posts SET status = 'publishing', updated_at = datetime('now')
      WHERE id = ? AND status = 'scheduled'
    `).bind(row.id).run();
    if (!claim.meta?.changes) continue;

    const fail = async message => {
      await env.DB.prepare("UPDATE posts SET status = 'failed', last_error = ?, updated_at = datetime('now') WHERE id = ? AND status = 'publishing'")
        .bind(String(message).slice(0, 500), row.id).run();
      await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'error', ?)")
        .bind(row.id, String(message).slice(0, 500)).run();
    };

    try {
      if (row.connection_status !== "connected" || !row.access_token_encrypted) throw new Error("Threads 帳戶未連接，排程發布失敗。");
      let scopes = [];
      try { scopes = JSON.parse(row.granted_scopes || "[]"); } catch {}
      if (!Array.isArray(scopes) || !scopes.includes("threads_content_publish")) throw new Error("Threads 帳戶缺少發布權限。");
      const token = await decryptThreadsToken(row.access_token_encrypted, env);
      let container = null;
      try { container = row.media_json ? JSON.parse(row.media_json) : null; } catch {}

      if (!container?.container_id) {
        const form = new URLSearchParams({ media_type: "TEXT", text: row.post_text, access_token: token });
        const response = await fetch(`https://graph.threads.com/v1.0/${encodeURIComponent(row.threads_user_id)}/threads`, {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.id) throw new Error(data?.error?.message || "無法建立 Threads 貼文容器。");
        const createdAt = new Date().toISOString();
        await env.DB.prepare(`
          UPDATE posts SET status = 'scheduled', media_json = ?, updated_at = datetime('now')
          WHERE id = ? AND status = 'publishing'
        `).bind(JSON.stringify({ container_id: String(data.id), container_created_at: createdAt }), row.id).run();
        continue;
      }

      const readyAt = Date.parse(container.container_created_at || "") + 30000;
      if (!Number.isFinite(readyAt) || Date.now() < readyAt) {
        await env.DB.prepare("UPDATE posts SET status = 'scheduled', updated_at = datetime('now') WHERE id = ? AND status = 'publishing'")
          .bind(row.id).run();
        continue;
      }

      const form = new URLSearchParams({ creation_id: String(container.container_id), access_token: token });
      const response = await fetch(`https://graph.threads.com/v1.0/${encodeURIComponent(row.threads_user_id)}/threads_publish`, {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.id) throw new Error(data?.error?.message || "Threads 正式發布失敗。");

      await env.DB.prepare(`
        UPDATE posts SET status = 'published', remote_post_id = ?, published_at = datetime('now'),
          scheduled_at = NULL, last_error = NULL, updated_at = datetime('now')
        WHERE id = ? AND status = 'publishing'
      `).bind(String(data.id), row.id).run();
      await env.DB.prepare("INSERT INTO publish_logs (post_id, outcome, response_summary) VALUES (?, 'success', ?)")
        .bind(row.id, "Scheduled Threads post published: " + String(data.id)).run();
    } catch (error) {
      await fail(error?.message || "排程發布發生未知錯誤。");
    }
  }
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(processDue(env));
  },
  async fetch() {
    return json({ ok: true, service: "Threads Desk Scheduler" });
  }
};
