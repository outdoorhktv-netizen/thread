import { getAdmin, json } from "../auth/_auth.js";

const EDITABLE = {
  client_name: 120,
  company_name: 160,
  brand_description: 4000,
  target_audience: 2000,
  brand_voice: 500,
  content_goals: 2000,
  notes: 4000
};

function clean(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

function clientId(context) {
  const id = Number(context.params.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function onRequestGet(context) {
  const admin = await getAdmin(context.request, context.env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const id = clientId(context);
  if (!id) return json({ ok: false, error: "invalid_client_id" }, 400);

  const client = await context.env.DB.prepare(
    `SELECT id, client_name, company_name, brand_description, target_audience,
            brand_voice, preferred_language, content_goals, notes, status,
            created_at, updated_at
     FROM clients WHERE id = ?`
  ).bind(id).first();

  return client
    ? json({ ok: true, data: client })
    : json({ ok: false, error: "client_not_found" }, 404);
}

export async function onRequestPatch(context) {
  const admin = await getAdmin(context.request, context.env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const id = clientId(context);
  if (!id) return json({ ok: false, error: "invalid_client_id" }, 400);

  let body;
  try { body = await context.request.json(); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_body" }, 400);

  const fields = [];
  const values = [];
  for (const [key, max] of Object.entries(EDITABLE)) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      const value = clean(body[key], max);
      if (key === "client_name" && !value) {
        return json({ ok: false, error: "client_name_required" }, 400);
      }
      fields.push(`${key} = ?`);
      values.push(value);
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "preferred_language")) {
    const language = clean(body.preferred_language, 10);
    if (!["zh-Hant", "zh-Hans", "en"].includes(language)) {
      return json({ ok: false, error: "invalid_preferred_language" }, 400);
    }
    fields.push("preferred_language = ?");
    values.push(language);
  }

  if (Object.prototype.hasOwnProperty.call(body, "status")) {
    const status = clean(body.status, 20);
    if (!["active", "paused", "archived"].includes(status)) {
      return json({ ok: false, error: "invalid_status" }, 400);
    }
    const current = await context.env.DB.prepare("SELECT status FROM clients WHERE id=?").bind(id).first();
    if (!current) return json({ ok: false, error: "client_not_found" }, 404);
    if (status === "archived") {
      const pending = await context.env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE client_id=? AND status='scheduled'").bind(id).first();
      if (Number(pending?.n || 0) > 0) return json({ ok:false, error:"pending_scheduled_posts", pending_count:Number(pending.n), detail:"仍有尚未發布的排程貼文。請先在客戶營運頁處理排程，再封存。" }, 409);
    }
    if (status === "active" && current.status !== "active") {
      const overdue = await context.env.DB.prepare("SELECT COUNT(*) AS n FROM posts WHERE client_id=? AND status='scheduled' AND scheduled_at <= datetime('now')").bind(id).first();
      if (Number(overdue?.n || 0) > 0) {
        fields.push("backlog_hold_before = datetime('now')");
      } else {
        fields.push("backlog_hold_before = NULL");
      }
    }
    fields.push("status = ?");
    values.push(status);
  }

  if (!fields.length) return json({ ok: false, error: "no_valid_fields" }, 400);

  fields.push("updated_at = datetime('now')");
  values.push(id);
  const result = await context.env.DB.prepare(
    `UPDATE clients SET ${fields.join(", ")} WHERE id = ?`
  ).bind(...values).run();

  if (!result.meta.changes) return json({ ok: false, error: "client_not_found" }, 404);

  const client = await context.env.DB.prepare(
    `SELECT id, client_name, company_name, brand_description, target_audience,
            brand_voice, preferred_language, content_goals, notes, status,
            created_at, updated_at
     FROM clients WHERE id = ?`
  ).bind(id).first();

  return json({ ok: true, data: client });
}
