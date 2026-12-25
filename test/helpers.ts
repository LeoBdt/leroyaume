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
  const profile: Profile = { id, username: `u${id}`, displayName: `Membre ${id}` };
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
