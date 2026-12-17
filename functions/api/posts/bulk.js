import { getAdmin, json } from "../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function hashRequest(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: "invalid_request_body" }, 400);
  }

  const clientId = positiveId(body.client_id);
  const accountId = positiveId(body.threads_account_id);
  if (!clientId || !accountId) {
    return json({ ok: false, error: "client_and_account_required" }, 400);
  }
  if (!Array.isArray(body.posts) || body.posts.length < 1 || body.posts.length > 50) {
    return json({ ok: false, error: "posts_must_contain_1_to_50_items" }, 400);
  }

  const encoder = new TextEncoder();
  const posts = body.posts.map((item, index) => {
    const postText = String(typeof item === "string" ? item : item?.post_text || "").trim();
    return { row: index + 1, post_text: postText, bytes: encoder.encode(postText).length };
  });

  const invalid = posts.filter(post => !post.post_text || post.bytes > 500);
  if (invalid.length) {
    return json({
      ok: false,
      error: "invalid_posts",
      invalid: invalid.map(post => ({
        row: post.row,
        reason: !post.post_text ? "empty" : "over_500_bytes",
        bytes: post.bytes
      }))
    }, 400);
  }

  const idempotencyKey = typeof body.idempotency_key === "string" && body.idempotency_key.trim()
    ? body.idempotency_key.trim()
    : crypto.randomUUID();
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(idempotencyKey)) {
    return json({ ok: false, error: "invalid_idempotency_key" }, 400);
  }

  const requestHash = await hashRequest({
    client_id: clientId,
    threads_account_id: accountId,
    posts: posts.map(post => post.post_text)
  });

  const inserted = await env.DB.prepare(`
    INSERT INTO post_import_batches
      (idempotency_key, client_id, threads_account_id, request_hash, status)
    VALUES (?, ?, ?, ?, 'processing')
    ON CONFLICT(idempotency_key) DO NOTHING
    RETURNING idempotency_key
  `).bind(idempotencyKey, clientId, accountId, requestHash).first();

  if (!inserted) {
    const existing = await env.DB.prepare(`
      SELECT request_hash, status, created_count, total_count
      FROM post_import_batches WHERE idempotency_key = ? LIMIT 1
    `).bind(idempotencyKey).first();

    if (!existing) return json({ ok: false, error: "import_state_unavailable", retryable: true }, 503);
    if (existing.request_hash !== requestHash) {
      return json({ ok: false, error: "idempotency_key_conflict", detail: "這個匯入識別碼已用於不同內容。請重新選擇檔案後再試。" }, 409);
    }
    if (existing.status === "completed") {
      return json({
        ok: true, created: existing.created_count || 0,
        total: existing.total_count || posts.length,
        status: "draft", duplicate_request: true
      }, 200);
    }

    const reclaimed = await env.DB.prepare(`
      UPDATE post_import_batches
      SET status = 'processing', updated_at = datetime('now')
      WHERE idempotency_key = ?
        AND (status = 'failed' OR (status = 'processing' AND updated_at <= datetime('now', '-5 minutes')))
    `).bind(idempotencyKey).run();

    if (!reclaimed.meta?.changes) {
      return json({
        ok: false, error: "import_in_progress",
        detail: "這批草稿仍在處理中，請稍候再查看；請勿重新建立另一批匯入。"
      }, 409);
    }
  }

  const account = await env.DB.prepare(`
    SELECT a.id
    FROM threads_accounts a
    JOIN clients c ON c.id = a.client_id
    WHERE a.id = ? AND a.client_id = ?
      AND a.connection_status = 'connected'
      AND a.access_token_encrypted IS NOT NULL
      AND c.status = 'active'
    LIMIT 1
  `).bind(accountId, clientId).first();

  if (!account) {
    await env.DB.prepare(`
      UPDATE post_import_batches SET status = 'failed', updated_at = datetime('now')
      WHERE idempotency_key = ? AND status = 'processing'
    `).bind(idempotencyKey).run();
    return json({ ok: false, error: "connected_account_required" }, 400);
  }

  const statements = posts.map(post => env.DB.prepare(`
    INSERT INTO posts (client_id, threads_account_id, post_text, status)
    VALUES (?, ?, ?, 'draft')
  `).bind(clientId, accountId, post.post_text));

  statements.push(env.DB.prepare(`
    UPDATE post_import_batches
    SET status = 'completed', created_count = ?, total_count = ?, updated_at = datetime('now')
    WHERE idempotency_key = ? AND status = 'processing'
  `).bind(posts.length, posts.length, idempotencyKey));

  try {
    await env.DB.batch(statements);
  } catch {
    await env.DB.prepare(`
      UPDATE post_import_batches SET status = 'failed', updated_at = datetime('now')
      WHERE idempotency_key = ? AND status = 'processing'
    `).bind(idempotencyKey).run();
    return json({ ok: false, error: "bulk_import_failed", detail: "匯入未完成。你可以按「重試匯入」；系統會先核對上一個結果，不會重複建立已完成的草稿。" }, 503);
  }

  return json({ ok: true, created: posts.length, total: posts.length, status: "draft" }, 201);
}