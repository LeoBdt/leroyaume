import { handleApi, json } from "./http/router";
import { withSecurityHeaders } from "./http/security";

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    let response: Response;
    try {
      response = pathname.startsWith("/api/") ? await handleApi(request, env) : await env.ASSETS.fetch(request);
    } catch (error) {
      // Le détail part dans les journaux du Worker, jamais dans la réponse.
      console.error("unhandled", error instanceof Error ? error.name : "unknown");
      response = json({ error: "internal" }, 500);
    }
    return withSecurityHeaders(response, env.ENVIRONMENT);
  },
} satisfies ExportedHandler<Env>;
