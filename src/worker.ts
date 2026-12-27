import { tidy } from "./core/deployments";
import { trashLimit } from "./core/projects";
import { advanceDue } from "./core/pushes";
import { founders } from "./http/auth";
import { githubKey } from "./http/github";
import { hostAccess } from "./http/hosts";
import { iconRequest, withPreview } from "./http/preview";
import { handleApi, json } from "./http/router";
import { redirectToHttps, withSecurityHeaders } from "./http/security";

export default {
  async fetch(request, env, context): Promise<Response> {
    const redirect = redirectToHttps(request);
    if (redirect) return withSecurityHeaders(redirect, env.ENVIRONMENT);

    const { pathname } = new URL(request.url);
    let response: Response;
    try {
      response = pathname.startsWith("/api/")
        ? await handleApi(request, env, (work) => context.waitUntil(work))
        : withPreview(await env.ASSETS.fetch(iconRequest(request, env.ENVIRONMENT)), pathname, env.ENVIRONMENT);
    } catch (error) {
      // Le détail part dans les journaux du Worker, jamais dans la réponse.
      console.error("unhandled", error instanceof Error ? error.name : "unknown");
      response = json({ error: "internal" }, 500);
    }
    const secured = withSecurityHeaders(response, env.ENVIRONMENT);
    // Un onglet déjà ouvert y voit qu'une autre version est en ligne.
    secured.headers.set("X-Site-Commit", import.meta.env.VITE_COMMIT);
    return secured;
  },

  /** Chaque minute. */
  async scheduled(_event, env): Promise<void> {
    await advanceDue(env.DB, githubKey(env), hostAccess(env), founders(env));
    await tidy(env.DB, hostAccess(env), trashLimit());
  },
} satisfies ExportedHandler<Env>;
