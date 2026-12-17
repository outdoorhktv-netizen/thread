import { getAdmin, json } from "../../auth/_auth.js";

export async function onRequestPatch({ request, env, params }) {
  const admin = await getAdmin(request, env);
  if (!admin) return json({ ok: false, error: "unauthorized" }, 401);

  const accountId = Number(params.id);
  if (!Number.isSafeInteger(accountId) || accountId < 1) {
    return json({ ok: false, error: "invalid_account_id" }, 400);
  }

  let body;
  try { body = await request.json(); } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const brandId = body?.brand_id === null || body?.brand_id === "" ? null : Number(body?.brand_id);
  if (brandId !== null && (!Number.isSafeInteger(brandId) || brandId < 1)) {
    return json({ ok: false, error: "invalid_brand_id" }, 400);
  }

  const account = await env.DB.prepare(
    "SELECT id, client_id FROM threads_accounts WHERE id = ? LIMIT 1"
  ).bind(accountId).first();
  if (!account) return json({ ok: false, error: "account_not_found" }, 404);

  if (brandId !== null) {
    const brand = await env.DB.prepare(
      "SELECT id FROM brands WHERE id = ? AND client_id = ? AND status = 'active' LIMIT 1"
    ).bind(brandId, account.client_id).first();
    if (!brand) {
      return json({
        ok: false,
        error: "brand_client_mismatch",
        message: "只能配對同一位客戶旗下的啟用中品牌。"
      }, 400);
    }
  }

  await env.DB.prepare(
    "UPDATE threads_accounts SET brand_id = ?, updated_at = datetime('now') WHERE id = ?"
  ).bind(brandId, accountId).run();

  return json({ ok: true, account_id: accountId, brand_id: brandId });
}
