import { getAdmin, json } from "../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  if (!body || typeof body !== "object" || Array.isArray(body)) {\n    return json({ ok: false, error: "invalid_request_body" }, 400);\n  }\n\n  const clientId = positiveId(body.client_id);
  const accountId = positiveId(body.threads_account_id);
  if (!clientId || !accountId) {
    return json({ ok: false, error: "client_and_account_required" }, 400);
  }
  if (!Array.isArray(body.posts) || body.posts.length < 1 || body.posts.length > 50) {
    return json({ ok: false, error: "posts_must_contain_1_to_50_items" }, 400);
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
    return json({ ok: false, error: "connected_account_required" }, 400);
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

  const statements = posts.map(post => env.DB.prepare(`
    INSERT INTO posts (client_id, threads_account_id, post_text, status)
    VALUES (?, ?, ?, 'draft')
  `).bind(clientId, accountId, post.post_text));

  const results = await env.DB.batch(statements);
  const created = results.filter(result => result.success !== false).length;
  return json({ ok: true, created, total: posts.length, status: "draft" }, 201);
}
