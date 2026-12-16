import { getAdmin } from "./api/auth/_auth.js";

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const admin = await getAdmin(context.request, context.env);
    if (!admin) return Response.redirect(new URL("/login.html", url), 302);
  }
  return context.next();
}
