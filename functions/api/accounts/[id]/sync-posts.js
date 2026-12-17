import { getAdmin, json } from "../../auth/_auth.js";
import { decryptThreadsToken } from "../_crypto.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function canonicalThreadsPermalink(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" ||
        !["threads.com", "www.threads.com", "threads.net", "www.threads.net"].includes(url.hostname) ||
        !/\/post\/[^/]+/.test(url.pathname)) return null;
    return "https://threads.com" + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function safeNextUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "graph.threads.com") return null;
    return url;
  } catch {
    return null;
  }
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const accountId = positiveId(params?.id);
  if (!accountId) return json({ ok: false, error: "invalid_account_id" }, 400);

  const account = await env.DB.prepare(`
    SELECT id, client_id, threads_user_id, username, access_token_encrypted,
           granted_scopes, connection_status
    FROM threads_accounts WHERE id = ? LIMIT 1
  `).bind(accountId).first();

  if (!account || account.connection_status !== "connected" ||
      !account.access_token_encrypted || !account.threads_user_id) {
    return json({ ok: false, error: "connected_account_required" }, 400);
  }
  if (!String(account.granted_scopes || "").split(/[ ,]+/).includes("threads_basic")) {
    return json({ ok: false, error: "threads_basic_permission_required" }, 403);
  }

  let token;
  try {
    token = await decryptThreadsToken(account.access_token_encrypted, env);
  } catch {
    return json({ ok: false, error: "token_decryption_failed" }, 500);
  }

  // Load manually verified records once. A matching permalink lets history sync
  // attach Meta's real post ID to the existing record instead of importing a duplicate.
  const manualRows = await env.DB.prepare(`
    SELECT id, media_json FROM posts
    WHERE threads_account_id = ? AND client_id = ? AND status = 'published'
      AND remote_post_id IS NULL AND media_json LIKE '%"manually_verified":true%'
    ORDER BY id DESC LIMIT 200
  `).bind(account.id, account.client_id).all();
  const manualByPermalink = new Map();
  for (const row of manualRows.results || []) {
    try {
      const media = JSON.parse(row.media_json || "{}");
      const key = canonicalThreadsPermalink(media.permalink);
      if (media.manually_verified === true && key && !manualByPermalink.has(key)) {
        manualByPermalink.set(key, { id: row.id, media });
      }
    } catch {}
  }

  let nextUrl = new URL(`https://graph.threads.com/v1.0/${encodeURIComponent(account.threads_user_id)}/threads`);
  nextUrl.searchParams.set("fields", "id,username,text,media_type,media_product_type,permalink,timestamp,is_quote_post");
  nextUrl.searchParams.set("limit", "100");
  nextUrl.searchParams.set("access_token", token);

  let imported = 0;
  let reconciled = 0;
  let skipped = 0;
  let fetched = 0;
  let pages = 0;
  const maxPages = 5;

  try {
    while (nextUrl && pages < maxPages) {
      const response = await fetch(nextUrl.toString(), { method: "GET" });
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload?.data)) {
        return json({
          ok: false,
          error: "meta_posts_fetch_failed",
          message: payload?.error?.message || "Meta 暫時未能讀取貼文，請稍後重試。",
          fetched, imported, reconciled, skipped
        }, response.status === 401 || response.status === 403 ? 400 : 502);
      }

      pages++;
      for (const item of payload.data) {
        if (!item?.id) continue;
        fetched++;

        const remoteId = String(item.id);
        const exists = await env.DB.prepare(
          "SELECT id FROM posts WHERE remote_post_id = ? LIMIT 1"
        ).bind(remoteId).first();
        if (exists) {
          skipped++;
          continue;
        }

        const text = String(item.text || "").trim() ||
          (item.media_type ? `[${item.media_type} 貼文]` : "[Threads 貼文]");
        const timestamp = item.timestamp && !Number.isNaN(Date.parse(item.timestamp))
          ? new Date(item.timestamp).toISOString().replace("T", " ").replace("Z", "")
          : null;
        const permalinkKey = canonicalThreadsPermalink(item.permalink);
        const manual = permalinkKey ? manualByPermalink.get(permalinkKey) : null;

        if (manual) {
          const media = {
            ...manual.media,
            reconciled_from_threads_sync: true,
            imported_from_threads: true,
            media_type: item.media_type || null,
            media_product_type: item.media_product_type || null,
            permalink: item.permalink || manual.media.permalink || null,
            is_quote_post: Boolean(item.is_quote_post),
            original_username: item.username || account.username
          };
          const linked = await env.DB.prepare(`
            UPDATE posts
            SET remote_post_id = ?, published_at = COALESCE(?, published_at),
                media_json = ?, last_error = NULL, updated_at = datetime('now')
            WHERE id = ? AND threads_account_id = ? AND status = 'published'
              AND remote_post_id IS NULL
          `).bind(remoteId, timestamp, JSON.stringify(media), manual.id, account.id).run();
          if (linked.meta?.changes) {
            reconciled++;
            manualByPermalink.delete(permalinkKey);
            continue;
          }
          // Another sync may have linked this row first. Do not create a second copy.
          skipped++;
          continue;
        }

        await env.DB.prepare(`
          INSERT INTO posts (
            client_id, threads_account_id, post_text, status,
            published_at, remote_post_id, media_json
          ) VALUES (?, ?, ?, 'published', ?, ?, ?)
        `).bind(
          account.client_id,
          account.id,
          text,
          timestamp,
          remoteId,
          JSON.stringify({
            imported_from_threads: true,
            media_type: item.media_type || null,
            media_product_type: item.media_product_type || null,
            permalink: item.permalink || null,
            is_quote_post: Boolean(item.is_quote_post),
            original_username: item.username || account.username
          })
        ).run();
        imported++;
      }

      nextUrl = safeNextUrl(payload.paging?.next);
      if (nextUrl) nextUrl.searchParams.set("access_token", token);
    }
  } catch (error) {
    return json({
      ok: false, error: "threads_sync_failed",
      message: error?.message || "同步過程發生錯誤。",
      fetched, imported, reconciled, skipped
    }, 502);
  }

  return json({
    ok: true,
    account: { id: account.id, username: account.username },
    fetched, imported, reconciled, skipped, pages,
    has_more: Boolean(nextUrl),
    message: nextUrl
      ? `已同步前 ${pages * 100} 篇；仍有更多歷史貼文，可再次同步。`
      : `同步完成：新增 ${imported} 篇、配對既有核實紀錄 ${reconciled} 篇、略過重複 ${skipped} 篇。`
  });
}
