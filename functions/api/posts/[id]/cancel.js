import { getAdmin, json } from "../../auth/_auth.js";

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestPost({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = positiveId(params.id);
  if (!id) return json({ ok: false, error: "invalid_post_id" }, 400);
  const result = await env.DB.prepare(`
    UPDATE posts SET status = 'draft', scheduled_at = NULL, media_json = NULL,
      last_error = NULL, updated_at = datetime('now')
    WHERE id = ? AND status = 'scheduled'
  `).bind(id).run();
  if (!result.meta?.changes) return json({ ok: false, error: "schedule_not_cancellable", detail: "找不到可取消的排程，或排程已開始執行。" }, 409);
  return json({ ok: true, id, status: "draft" });
}
