import { type ActivityQuery, listActivity } from "../core/audit";
import { readHealth } from "../core/health";
import { listMembers, type Member, parseMemberChange, updateMember } from "../core/members";
import type { Permission } from "../core/permissions";
import { Refusal, type RefusalCode } from "../core/refusal";
import { closeSession, readSession, type Session } from "../core/sessions";
import { finishLogin, founders, startLogin } from "./auth";
import { clearCookie, readCookie, SESSION_COOKIE } from "./cookies";
import { isAllowedOrigin, isSafeMethod } from "./security";

/** Façade HTTP : traduit une requête en appel au cœur, sans logique métier. */

const STATUS: Record<RefusalCode, number> = {
  invalid: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  founder_protected: 403,
  own_rights: 403,
  outranked: 403,
  cannot_grant: 403,
  conflict: 409,
  too_many: 429,
};

const MAX_BODY = 10_000;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refusal("invalid");
  try {
    return JSON.parse(text);
  } catch {
    throw new Refusal("invalid");
  }
}

function requirePermission(session: Session, permission: Permission): void {
  if (!session.member.permissions.includes(permission)) throw new Refusal("forbidden");
}

/** Le détail des droits d'une personne n'est montré qu'à elle-même et à qui les gère. */
function visibleTo(viewer: Member, member: Member) {
  if (viewer.id === member.id || viewer.permissions.includes("rights.manage")) return member;
  const {
    suspendedBy: _suspendedBy,
    revision: _revision,
    overrides: _overrides,
    permissions: _permissions,
    projectLimit: _projectLimit,
    ...summary
  } = member;
  return summary;
}

function readActivityQuery(request: Request, member: Member): ActivityQuery {
  const query = new URL(request.url).searchParams;
  const [before, outcome] = [query.get("before"), query.get("outcome")];
  if (before !== null && !/^\d{1,15}$/.test(before)) throw new Refusal("invalid");
  if (outcome !== null && outcome !== "ok" && outcome !== "refused" && outcome !== "failed")
    throw new Refusal("invalid");
  return {
    showRights: member.permissions.includes("rights.manage"),
    before: before === null ? undefined : Number(before),
    outcome: outcome ?? undefined,
  };
}

async function handlePublic(request: Request, env: Env, route: string): Promise<Response | null> {
  if (route === "GET /api/health" || route === "HEAD /api/health") {
    const health = await readHealth(env.DB, env.ENVIRONMENT, env.VERSION.id);
    return json(health, health.ok ? 200 : 503);
  }
  if (route.startsWith("GET /api/auth/")) {
    const allowed = await env.LOGIN_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" });
    if (!allowed.success) return new Response(null, { status: 302, headers: { Location: "/?erreur=trop" } });
  }
  if (route === "GET /api/auth/login") return startLogin(request, env);
  if (route === "GET /api/auth/callback") return finishLogin(request, env);
  return null;
}

async function handlePrivate(request: Request, env: Env, route: string, session: Session): Promise<Response> {
  const { member, csrfToken } = session;
  if (route === "GET /api/me") return json({ member, csrfToken });
  if (route === "POST /api/auth/logout") {
    await closeSession(env.DB, readCookie(request, SESSION_COOKIE) ?? "");
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie(SESSION_COOKIE) });
  }
  if (route === "GET /api/members") {
    const members = await listMembers(env.DB, founders(env));
    return json({ members: members.map((other) => visibleTo(member, other)) });
  }
  if (route === "GET /api/activity") {
    requirePermission(session, "activity.view");
    return json({ activity: await listActivity(env.DB, readActivityQuery(request, member)) });
  }
  const target = route.match(/^PATCH \/api\/members\/(\d{5,25})$/)?.[1];
  if (target) {
    const change = parseMemberChange(await readJson(request));
    return json({ member: visibleTo(member, await updateMember(env.DB, founders(env), member, target, change)) });
  }
  throw new Refusal("not_found");
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  if (!isAllowedOrigin(request)) return json({ error: "origin_refused" }, 403);
  const route = `${request.method} ${new URL(request.url).pathname}`;
  try {
    const open = await handlePublic(request, env, route);
    if (open) return open;

    const session = await readSession(env.DB, founders(env), readCookie(request, SESSION_COOKIE));
    if (!session) throw new Refusal("unauthenticated");
    if (!isSafeMethod(request.method) && request.headers.get("X-CSRF-Token") !== session.csrfToken) {
      return json({ error: "csrf_refused" }, 403);
    }
    if (request.method === "PATCH" && !(await env.CHANGE_LIMIT.limit({ key: session.member.id })).success) {
      throw new Refusal("too_many");
    }
    return await handlePrivate(request, env, route, session);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.code }, STATUS[error.code]);
    throw error;
  }
}
