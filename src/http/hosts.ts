import { type HostAccess, hostAuthorizeUrl, linkHost } from "../core/host-accounts";
import type { HostId } from "../core/hosts";
import type { Member } from "../core/members";
import { Refusal } from "../core/refusal";
import { randomToken } from "../core/sessions";
import { redirect } from "./auth";
import { clearCookie, HOST_COOKIE, readCookie, setCookie } from "./cookies";
import { returnPage } from "./github";

const CONNECT_SECONDS = 10 * 60;

export const hostAccess = (env: Env): HostAccess => ({
  apps: env.RAILWAY_CLIENT_ID
    ? { railway: { clientId: env.RAILWAY_CLIENT_ID, clientSecret: env.RAILWAY_CLIENT_SECRET } }
    : {},
  key: env.HOST_TOKENS_KEY,
});

const redirectUri = (request: Request, host: HostId) => `${new URL(request.url).origin}/api/${host}/callback`;

export function parseShared(input: unknown): boolean {
  const shared = (input as { shared?: unknown } | null)?.shared;
  if (typeof shared !== "boolean") throw new Refusal("invalid");
  return shared;
}

/** Prépare le départ vers l'hébergeur. */
export async function startHost(
  request: Request,
  env: Env,
  member: Member,
  host: HostId,
  input: unknown,
): Promise<{ url: string; cookie: string }> {
  const from = returnPage(input);
  const shared = parseShared(input);
  const departure = { redirectUri: redirectUri(request, host), state: randomToken(), verifier: randomToken() };
  const url = await hostAuthorizeUrl(hostAccess(env), member, host, shared, departure);
  const parts = [departure.state, departure.verifier, member.id, host, shared ? "royaume" : "moi", from];
  return { url, cookie: setCookie(HOST_COOKIE, parts.join("."), CONNECT_SECONDS) };
}

export async function finishHost(request: Request, env: Env, member: Member, host: HostId): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const [state, verifier, memberId, asked, scope, from] = (readCookie(request, HOST_COOKIE) ?? "").split(".");
  const back = (result: string) =>
    redirect(`${from || `/membres/${member.id}`}?${host}=${result}`, [clearCookie(HOST_COOKIE)]);

  // Le départ doit venir de cette personne, dans ce navigateur : sinon on lui relierait le compte d'un autre.
  if (!state || !verifier || query.get("state") !== state || memberId !== member.id || asked !== host) {
    return back("expiree");
  }
  const code = query.get("code");
  if (!code) return back("annulee");
  try {
    const departure = { redirectUri: redirectUri(request, host), verifier };
    await linkHost(env.DB, hostAccess(env), member, host, scope === "royaume", departure, code);
    return back("ok");
  } catch (error) {
    // Le message ne contient ni code ni accès : seulement l'étape et le statut renvoyé par l'hébergeur.
    console.error("host_failed", error instanceof Error ? error.message : "unknown");
    return back("panne");
  }
}
