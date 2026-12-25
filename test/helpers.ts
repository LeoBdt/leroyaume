import { env, exports } from "cloudflare:workers";
import { type Profile, recordLogin } from "../src/core/members";
import type { Role } from "../src/core/permissions";
import { openSession } from "../src/core/sessions";

export const ORIGIN = "https://royaume.test";
export const FOUNDERS = ["100000000000000001", "100000000000000002"];

export const call = (path: string, init?: RequestInit) =>
  exports.default.fetch(new Request(ORIGIN + path, { redirect: "manual", ...init }));

let next = 200000000000000000n;

/** Crée une personne connectée et renvoie de quoi agir en son nom. */
export async function signIn(role: Role = "utilisateur", id = String(next++)) {
  const profile: Profile = { id, username: `u${id}`, displayName: `Membre ${id}`, avatar: null };
  await recordLogin(env.DB, FOUNDERS, profile);
  await env.DB.prepare("UPDATE members SET role = ? WHERE id = ?").bind(role, id).run();
  const cookie = `__Host-session=${await openSession(env.DB, id)}`;
  const me = (await (await call("/api/me", { headers: { Cookie: cookie } })).json()) as { csrfToken: string };
  const headers = { Cookie: cookie, Origin: ORIGIN, "X-CSRF-Token": me.csrfToken };
  return {
    id,
    cookie,
    headers,
    get: (path: string) => call(path, { headers: { Cookie: cookie } }),
    change: (target: string, body: unknown) =>
      call(`/api/members/${target}`, { method: "PATCH", headers, body: JSON.stringify(body) }),
  };
}

export const errorOf = async (response: Response) => ((await response.json()) as { error?: string }).error;

/** Relie un compte GitHub avec ces dépôts, sans passer par GitHub. */
export async function giveRepositories(id: string, names: string[], syncedAt = Date.now()) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM github_accounts WHERE member_id = ?").bind(id),
    env.DB.prepare(
      "INSERT INTO github_accounts (member_id, github_id, login, complete, synced_at) VALUES (?, 1, 'compte', 1, ?)",
    ).bind(id, syncedAt),
    ...names.map((name, index) =>
      env.DB.prepare("INSERT INTO github_repositories VALUES (?, ?, 7, ?, 1, 'main')").bind(id, index + 1, name),
    ),
  ]);
}
