import { getAdmin, json } from "../auth/_auth.js";

function clean(value, max = 2000) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, max);
}

export async function onRequestGet({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const url = new URL(request.url);
  const q = clean(url.searchParams.get("q"), 100);
  const status = clean(url.searchParams.get("status"), 20);
  const where = [];
  const values = [];
  if (q) {
    where.push("(client_name LIKE ? OR company_name LIKE ?)");
    values.push(`%${q}%`, `%${q}%`);
  }
  if (["active", "paused", "archived"].includes(status)) {
    where.push("status = ?");
    values.push(status);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const result = await env.DB.prepare(
    `SELECT id, client_name, company_name, brand_description, target_audience,
            brand_voice, preferred_language, content_goals, notes, status,
            created_at, updated_at
     FROM clients ${clause} ORDER BY updated_at DESC, id DESC LIMIT 200`
  ).bind(...values).all();

  return json({ ok: true, total: result.results.length, data: result.results });
}

export async function onRequestPost({ request, env }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }

  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_body" }, 400);

  const clientName = clean(body.client_name, 120);
  if (!clientName) return json({ ok: false, error: "client_name_required" }, 400);

  const preferredLanguage = clean(body.preferred_language, 10) || "zh-Hant";
  if (!["zh-Hant", "zh-Hans", "en"].includes(preferredLanguage)) {
    return json({ ok: false, error: "invalid_preferred_language" }, 400);
  }

  const result = await env.DB.prepare(
    `INSERT INTO clients
      (client_name, company_name, brand_description, target_audience, brand_voice,
       preferred_language, content_goals, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    clientName,
    clean(body.company_name, 160),
    clean(body.brand_description),
    clean(body.target_audience, 2000),
    clean(body.brand_voice, 500),
    preferredLanguage,
    clean(body.content_goals, 2000),
    clean(body.notes)
  ).run();

  const client = await env.DB.prepare(
    `SELECT id, client_name, company_name, brand_description, target_audience,
            brand_voice, preferred_language, content_goals, notes, status,
            created_at, updated_at
     FROM clients WHERE id = ?`
  ).bind(result.meta.last_row_id).first();

  return json({ ok: true, data: client }, 201);
}
