import { avatarPath } from "./avatars";
import type { Profile } from "./members";
import { sha256 } from "./sessions";

/** Connexion Discord. Les jetons reçus servent une seule fois, puis sont révoqués : rien n'est gardé. */

const API = "https://discord.com/api/v10";
const SCOPES = "identify guilds.members.read";

export interface DiscordApp {
  clientId: string;
  clientSecret: string;
  guildId: string;
}

export async function authorizeUrl(
  app: DiscordApp,
  redirectUri: string,
  state: string,
  verifier: string,
): Promise<string> {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: app.clientId,
    scope: SCOPES,
    state,
    redirect_uri: redirectUri,
    prompt: "none",
    code_challenge: await sha256(verifier),
    code_challenge_method: "S256",
  });
  return `https://discord.com/oauth2/authorize?${query}`;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 100) : null;

/** Échange le code contre l'identité de la personne. Renvoie `null` si elle n'est pas sur le serveur. */
export async function identify(
  app: DiscordApp,
  redirectUri: string,
  code: string,
  verifier: string,
): Promise<Profile | null> {
  const form = (fields: Record<string, string>): RequestInit => ({
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(8000),
  });

  const exchange = await fetch(
    `${API}/oauth2/token`,
    form({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }),
  );
  if (!exchange.ok) throw new Error(`discord_token_${exchange.status}`);
  const { access_token: token } = (await exchange.json()) as { access_token: string };

  try {
    const response = await fetch(`${API}/users/@me/guilds/${app.guildId}/member`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`discord_member_${response.status}`);
    const { nick, avatar, user } = (await response.json()) as {
      nick?: unknown;
      avatar?: unknown;
      user?: { id?: unknown; username?: unknown; global_name?: unknown; avatar?: unknown };
    };
    const username = text(user?.username);
    if (typeof user?.id !== "string" || !/^\d{5,25}$/.test(user.id) || !username) {
      throw new Error("discord_member_shape");
    }
    return {
      id: user.id,
      username,
      displayName: text(nick) ?? text(user.global_name) ?? username,
      avatar: avatarPath(app.guildId, user.id, avatar, user.avatar),
    };
  } finally {
    await fetch(`${API}/oauth2/token/revoke`, form({ token, token_type_hint: "access_token" })).catch(() => {});
  }
}
