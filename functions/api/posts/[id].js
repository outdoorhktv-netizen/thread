import { getAdmin, json } from "../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestPatch({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = positiveId(params.id);
  if (!id) return json({ ok: false, error: "invalid_post_id" }, 400);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const postText = String(body.post_text || "").trim();
  const accountId = positiveId(body.threads_account_id);
  if (!postText) return json({ ok: false, error: "post_text_required" }, 400);
  if (new TextEncoder().encode(postText).length > 500) return json({ ok: false, error: "post_text_too_long" }, 400);
  if (!accountId) return json({ ok: false, error: "connected_account_required" }, 400);

  const post = await env.DB.prepare("SELECT id, client_id, status FROM posts WHERE id = ? LIMIT 1").bind(id).first();
  if (!post) return json({ ok: false, error: "post_not_found" }, 404);
  if (!["draft", "failed"].includes(post.status)) return json({ ok: false, error: "post_not_editable" }, 409);

  const account = await env.DB.prepare(`
    SELECT id FROM threads_accounts
    WHERE id = ? AND client_id = ? AND connection_status = 'connected'
      AND access_token_encrypted IS NOT NULL LIMIT 1
  `).bind(accountId, post.client_id).first();
  if (!account) return json({ ok: false, error: "connected_account_required" }, 400);

  await env.DB.prepare(`
    UPDATE posts SET threads_account_id = ?, post_text = ?, status = 'draft',
      media_json = NULL, last_error = NULL, updated_at = datetime('now')
    WHERE id = ? AND status IN ('draft','failed')
  `).bind(accountId, postText, id).run();
  return json({ ok: true, id, status: "draft" });
}
