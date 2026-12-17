import { getAdmin, json } from "../auth/_auth.js";

const clean = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const positiveId = (v) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id");
  const values = [];
  let where = "";
  if (clientId) {
    const id = positiveId(clientId);
    if (!id) return json({ ok: false, error: "invalid_client_id" }, 400);
    where = "WHERE b.client_id = ?";
    values.push(id);
  }
  const result = await env.DB.prepare(`
    SELECT b.*, c.client_name
    FROM brands b JOIN clients c ON c.id = b.client_id
    ${where}
    ORDER BY c.client_name COLLATE NOCASE, b.brand_name COLLATE NOCASE, b.id
    LIMIT 500
  `).bind(...values).all();
  return json({ ok: true, total: result.results.length, data: result.results });
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const clientId = positiveId(body?.client_id);
  const brandName = clean(body?.brand_name, 160);
  if (!clientId) return json({ ok: false, error: "invalid_client_id" }, 400);
  if (!brandName) return json({ ok: false, error: "brand_name_required" }, 400);
  const client = await env.DB.prepare("SELECT id FROM clients WHERE id = ?").bind(clientId).first();
  if (!client) return json({ ok: false, error: "client_not_found" }, 404);
  const language = clean(body.preferred_language, 10) || "zh-Hant";
  if (!["zh-Hant", "zh-Hans", "en"].includes(language)) return json({ ok: false, error: "invalid_preferred_language" }, 400);
  const result = await env.DB.prepare(`
    INSERT INTO brands
      (client_id, brand_name, website_url, industry, brand_description, target_audience,
       brand_voice, preferred_language, content_goals, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(clientId, brandName, clean(body.website_url, 500), clean(body.industry, 120),
    clean(body.brand_description), clean(body.target_audience, 2000), clean(body.brand_voice, 500),
    language, clean(body.content_goals, 2000), clean(body.notes)).run();
  const data = await env.DB.prepare("SELECT b.*, c.client_name FROM brands b JOIN clients c ON c.id=b.client_id WHERE b.id=?")
    .bind(result.meta.last_row_id).first();
  return json({ ok: true, data }, 201);
}
