import { authorizeUrl, type DiscordApp, identify } from "../core/discord";
import { recordLogin } from "../core/members";
import { openSession, randomToken, SESSION_SECONDS } from "../core/sessions";
import { clearCookie, LOGIN_COOKIE, readCookie, SESSION_COOKIE, setCookie } from "./cookies";

const LOGIN_SECONDS = 10 * 60;

export const founders = (env: Env): string[] => env.FOUNDER_IDS.split(",").map((id) => id.trim());

const discordApp = (env: Env): DiscordApp => ({
  clientId: env.DISCORD_CLIENT_ID,
  clientSecret: env.DISCORD_CLIENT_SECRET,
  guildId: env.DISCORD_GUILD_ID,
});

const redirectUri = (request: Request): string => `${new URL(request.url).origin}/api/auth/callback`;

export function redirect(location: string, cookies: string[]): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}

export async function startLogin(request: Request, env: Env): Promise<Response> {
  const state = randomToken();
  const verifier = randomToken();
  const location = await authorizeUrl(discordApp(env), redirectUri(request), state, verifier);
  return redirect(location, [setCookie(LOGIN_COOKIE, `${state}.${verifier}`, LOGIN_SECONDS)]);
}

export async function finishLogin(request: Request, env: Env): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const [state, verifier] = (readCookie(request, LOGIN_COOKIE) ?? "").split(".");
  const fail = (reason: string) => redirect(`/?erreur=${reason}`, [clearCookie(LOGIN_COOKIE)]);

  // Sans cette égalité, un autre site pourrait connecter quelqu'un à un compte qui n'est pas le sien.
  if (!state || !verifier || query.get("state") !== state) return fail("expiree");
  const code = query.get("code");
  if (!code) return fail("annulee");

  try {
    const profile = await identify(discordApp(env), redirectUri(request), code, verifier);
    if (!profile) return fail("hors-serveur");
    const member = await recordLogin(env.DB, founders(env), profile);
    if (member.suspended) return fail("suspendu");
    const token = await openSession(env.DB, member.id);
    return redirect("/", [clearCookie(LOGIN_COOKIE), setCookie(SESSION_COOKIE, token, SESSION_SECONDS)]);
  } catch (error) {
    // Le message ne contient ni code ni jeton : seulement l'étape et le statut renvoyé par Discord.
    console.error("login_failed", error instanceof Error ? error.message : "unknown");
    return fail("discord");
  }
}
