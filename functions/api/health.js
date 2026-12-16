export async function onRequest({ env }) {
  const result = {
    ok: true,
    service: "Threads Desk API",
    version: "0.1.0",
    database: "not_configured"
  };
  if (env.DB) {
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();
      result.database = "connected";
    } catch (error) {
      result.database = "error";
      result.database_error = error instanceof Error ? error.message : "Database check failed";
    }
  }
  return Response.json(result, {
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    }
  });
}