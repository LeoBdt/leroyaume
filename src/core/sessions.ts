import { type Member, type MemberRow, SELECT_MEMBER, toMember } from "./members";

/**
 * Une session dure 24 heures, sans prolongation. À la reconnexion, Discord confirme que la personne est
 * toujours membre du serveur : quelqu'un qui le quitte perd donc l'accès dans la journée.
 */
export const SESSION_SECONDS = 24 * 60 * 60;

export interface Session {
  member: Member;
  csrfToken: string;
}

export function randomToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export async function sha256(value: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

/** Ouvre une session et renvoie son jeton, qui n'est gardé nulle part côté serveur. */
export async function openSession(db: D1Database, memberId: string): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    db
      .prepare("INSERT INTO sessions (token_hash, member_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token), memberId, randomToken(), now + SESSION_SECONDS * 1000),
  ]);
  return token;
}

export async function readSession(
  db: D1Database,
  founders: readonly string[],
  token: string | null,
): Promise<Session | null> {
  if (!token) return null;
  // Une seule requête : elle précède toutes les autres, à chaque demande.
  const row = await db
    .prepare(
      `SELECT found.*, s.csrf_token FROM sessions s JOIN (${SELECT_MEMBER}) found ON found.id = s.member_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .bind(await sha256(token), Date.now())
    .first<MemberRow & { csrf_token: string }>();
  if (!row) return null;
  const member = toMember(row, founders);
  return member.suspended ? null : { member, csrfToken: row.csrf_token };
}

export async function closeSession(db: D1Database, token: string): Promise<void> {
  await db
    .prepare("DELETE FROM sessions WHERE token_hash = ?")
    .bind(await sha256(token))
    .run();
}
