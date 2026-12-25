import { readHealth } from "../core/health";
import { isAllowedOrigin } from "./security";

/** Façade HTTP : traduit une requête en appel au cœur, sans logique métier. */

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  if (!isAllowedOrigin(request)) return json({ error: "origin_refused" }, 403);

  const { pathname } = new URL(request.url);
  if (pathname === "/api/health") {
    if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405);
    const health = await readHealth(env.DB, env.ENVIRONMENT, env.VERSION.id);
    return json(health, health.ok ? 200 : 503);
  }
  return json({ error: "not_found" }, 404);
}
