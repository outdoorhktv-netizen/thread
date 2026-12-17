import { getAdmin, json } from "../auth/_auth.js";

const clean = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const EDITABLE = {
  brand_name: 160, website_url: 500, industry: 120, brand_description: 4000,
  target_audience: 2000, brand_voice: 500, content_goals: 2000, notes: 4000
};

export async function onRequestPatch(context) {
  const admin = await getAdmin(context.request, context.env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const id = Number(context.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: "invalid_brand_id" }, 400);
  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_body" }, 400);
  const fields = [], values = [];
  for (const [key, max] of Object.entries(EDITABLE)) {
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      const value = clean(body[key], max);
      if (key === "brand_name" && !value) return json({ ok: false, error: "brand_name_required" }, 400);
      fields.push(key + " = ?");
      values.push(value);
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, "preferred_language")) {
    const language = clean(body.preferred_language, 10);
    if (!["zh-Hant", "zh-Hans", "en"].includes(language)) return json({ ok: false, error: "invalid_preferred_language" }, 400);
    fields.push("preferred_language = ?");
    values.push(language);
  }
  if (Object.prototype.hasOwnProperty.call(body, "status")) {
    const status = clean(body.status, 20);
    if (!["active", "archived"].includes(status)) return json({ ok: false, error: "invalid_status" }, 400);
    fields.push("status = ?");
    values.push(status);
  }
  if (!fields.length) return json({ ok: false, error: "no_valid_fields" }, 400);
  fields.push("updated_at = datetime('now')");
  values.push(id);
  const result = await context.env.DB.prepare("UPDATE brands SET " + fields.join(", ") + " WHERE id = ?").bind(...values).run();
  if (!result.meta.changes) return json({ ok: false, error: "brand_not_found" }, 404);
  const data = await context.env.DB.prepare("SELECT b.*, c.client_name FROM brands b JOIN clients c ON c.id=b.client_id WHERE b.id=?").bind(id).first();
  return json({ ok: true, data });
}
