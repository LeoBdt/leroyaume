import { Refusal } from "./refusal";

/** Photos Discord. Elles passent par le site : Discord ne voit pas l'adresse IP de qui les regarde. */

const CDN = "https://cdn.discordapp.com";
const HASH = /^(a_)?[0-9a-f]{32}$/;
const MAX_BYTES = 500_000;

/** Où lire la photo : celle choisie pour le serveur, sinon celle du compte. */
export function avatarPath(guildId: string, userId: string, onServer: unknown, onAccount: unknown): string | null {
  if (typeof onServer === "string" && HASH.test(onServer)) {
    return `guilds/${guildId}/users/${userId}/avatars/${onServer}`;
  }
  return typeof onAccount === "string" && HASH.test(onAccount) ? `avatars/${userId}/${onAccount}` : null;
}

/** Change avec la photo : le navigateur peut donc la garder longtemps. */
export const avatarVersion = (path: string | null): string | null => path?.split("/").at(-1)?.slice(-8) ?? null;

export async function readAvatar(db: D1Database, memberId: string): Promise<ArrayBuffer> {
  const row = await db
    .prepare("SELECT avatar FROM members WHERE id = ?")
    .bind(memberId)
    .first<{ avatar: string | null }>();
  if (!row?.avatar) throw new Refusal("not_found");
  const response = await fetch(`${CDN}/${row.avatar}.webp?size=128`, {
    signal: AbortSignal.timeout(5000),
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 86_400, "400-599": 0 } },
  }).catch(() => null);
  // Une photo changée depuis la dernière connexion n'existe plus : l'initiale prend sa place.
  if (!response?.ok || response.headers.get("Content-Type") !== "image/webp") throw new Refusal("not_found");
  const image = await response.arrayBuffer();
  if (image.byteLength > MAX_BYTES) throw new Refusal("not_found");
  return image;
}
