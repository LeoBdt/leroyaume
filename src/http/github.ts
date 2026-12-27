import { authorizeUrl, connectGithub, type GithubApp } from "../core/github";
import type { GithubKey } from "../core/github-app";
import type { Member } from "../core/members";
import { Refusal } from "../core/refusal";
import { randomToken } from "../core/sessions";
import { redirect } from "./auth";
import { clearCookie, GITHUB_COOKIE, readCookie, setCookie } from "./cookies";

const CONNECT_SECONDS = 10 * 60;

const githubApp = (env: Env): GithubApp => ({
  clientId: env.GITHUB_CLIENT_ID,
  clientSecret: env.GITHUB_CLIENT_SECRET,
});

export const githubKey = (env: Env): GithubKey => ({
  clientId: env.GITHUB_CLIENT_ID,
  privateKey: env.GITHUB_PRIVATE_KEY,
});

const redirectUri = (request: Request): string => `${new URL(request.url).origin}/api/github/callback`;

/** La page du site où revenir après un passage ailleurs, jamais une adresse extérieure. */
export function returnPage(input: unknown): string {
  const from = (input as { from?: unknown } | null)?.from;
  if (typeof from !== "string" || from.length > 100 || !/^(\/[a-z0-9]+)+$/.test(from)) throw new Refusal("invalid");
  return from;
}

/** Prépare le départ vers GitHub. */
export async function startGithub(
  request: Request,
  env: Env,
  member: Member,
  input: unknown,
): Promise<{ url: string; cookie: string }> {
  const from = returnPage(input);
  const state = randomToken();
  const verifier = randomToken();
  const url = await authorizeUrl(githubApp(env), redirectUri(request), state, verifier);
  const cookie = setCookie(GITHUB_COOKIE, [state, verifier, member.id, from].join("."), CONNECT_SECONDS);
  return { url, cookie };
}

export async function finishGithub(request: Request, env: Env, member: Member): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const [state, verifier, memberId, from] = (readCookie(request, GITHUB_COOKIE) ?? "").split(".");
  const back = (result: string) => redirect(`${from || "/projets"}?github=${result}`, [clearCookie(GITHUB_COOKIE)]);

  // Le départ doit venir de cette personne, dans ce navigateur : sinon on lui relierait le compte d'un autre.
  if (!state || !verifier || query.get("state") !== state || memberId !== member.id) return back("expiree");
  const code = query.get("code");
  if (!code) return back("annulee");
  try {
    await connectGithub(env.DB, githubApp(env), member, redirectUri(request), code, verifier);
    return back("ok");
  } catch (error) {
    // Le message ne contient ni code ni jeton : seulement l'étape et le statut renvoyé par GitHub.
    console.error("github_failed", error instanceof Error ? error.message : "unknown");
    return back("panne");
  }
}
