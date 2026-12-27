import { type ActivityQuery, listActivity } from "../core/audit";
import { readAvatar } from "../core/avatars";
import {
  chooseHost,
  deployService,
  isLogSource,
  leaveProjectHost,
  parseHostChoice,
  readDeployments,
  readServiceLogs,
  resumeService,
  stopService,
} from "../core/deployments";
import { disconnectGithub, readGithub } from "../core/github";
import { inspectRepository, readRepositoryIcon } from "../core/github-app";
import { refreshGithub } from "../core/github-refresh";
import { readHealth } from "../core/health";
import { listHosts, unlinkHost } from "../core/host-accounts";
import { repositoryPage } from "../core/hosting";
import { isHostId } from "../core/hosts";
import { MAX_ICON_BYTES, parseIcon, readIcon, removeIcon, setIcon } from "../core/icons";
import { listMembers, type Member, parseMemberChange, updateMember } from "../core/members";
import type { Permission } from "../core/permissions";
import { addService, removeService, updateService } from "../core/project-services";
import {
  createProject,
  listProjects,
  parseNewOwner,
  parseProjectChange,
  parseProjectInput,
  parseTeamRole,
  purgeProject,
  readProject,
  removeFromTeam,
  restoreProject,
  setTeamRole,
  transferProject,
  trashProject,
  updateProject,
} from "../core/projects";
import { Refusal, type RefusalCode } from "../core/refusal";
import { parseServiceChange, parseServiceInput } from "../core/services";
import { closeSession, readSession, type Session } from "../core/sessions";
import { parseVariable, parseVariableName, readVariables, removeVariable, setVariable } from "../core/variables";
import { finishLogin, founders, redirect, startLogin } from "./auth";
import { clearCookie, readCookie, SESSION_COOKIE } from "./cookies";
import { finishGithub, githubKey, startGithub } from "./github";
import { finishHost, hostAccess, parseShared, startHost } from "./hosts";
import { isAllowedOrigin, isSafeMethod } from "./security";
import { receiveNotice } from "./webhook";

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
  owner_protected: 403,
  limit_reached: 409,
  subdomain_taken: 409,
  subdomain_reserved: 409,
  service_name_taken: 409,
  service_limit: 409,
  last_service: 409,
  repository_unavailable: 403,
  github_unavailable: 502,
  github_reconnect: 409,
  host_unavailable: 409,
  host_missing: 409,
  host_relink: 409,
  host_down: 502,
  host_busy: 503,
  host_refused: 409,
  host_gone: 409,
  host_repository: 409,
  host_running: 409,
  not_running: 409,
  no_host: 409,
  no_repository: 409,
  deploying: 409,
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

/** Une image. L'adresse change avec elle, donc le navigateur la garde, mais jamais un cache partagé. */
const picture = (body: BodyInit, type: string, seconds = 7 * 24 * 60 * 60): Response =>
  new Response(body, { headers: { "Content-Type": type, "Cache-Control": `private, max-age=${seconds}` } });

async function readImage(request: Request): Promise<Uint8Array> {
  // La taille annoncée évite de lire un envoi démesuré, la taille reçue fait foi.
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_ICON_BYTES) throw new Refusal("invalid");
  return parseIcon(new Uint8Array(await request.arrayBuffer()));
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
    viewerId: member.id,
    showRights: member.permissions.includes("rights.manage"),
    showPrivateProjects:
      member.permissions.includes("projects.manage_all") || member.permissions.includes("projects.delete_all"),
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

/** Tout ce qui concerne les projets. Renvoie `null` si l'adresse ne correspond à rien. */
async function handleProjects(request: Request, env: Env, route: string, member: Member): Promise<Response | null> {
  const db = env.DB;
  const done = () => json({ ok: true });
  if (route === "GET /api/projects") return json({ projects: await listProjects(db, member) });
  if (route === "POST /api/projects") {
    return json({ project: await createProject(db, member, parseProjectInput(await readJson(request))) }, 201);
  }
  const [, method, id = "", rest = ""] = route.match(/^([A-Z]+) \/api\/projects\/([0-9a-f]{16})(\/.*)?$/) ?? [];
  if (!method) return null;
  if (rest === "") {
    if (method === "GET") return json(await readProject(db, member, id));
    if (method === "DELETE") return trashProject(db, member, id).then(done);
    if (method === "PATCH") {
      return json({ project: await updateProject(db, member, id, parseProjectChange(await readJson(request))) });
    }
  }
  if (method === "POST") {
    if (rest === "/restore") return json({ project: await restoreProject(db, member, id) });
    if (rest === "/transfer") {
      return transferProject(db, founders(env), member, id, parseNewOwner(await readJson(request))).then(done);
    }
    if (rest === "/purge") {
      const { confirm } = ((await readJson(request)) ?? {}) as { confirm?: unknown };
      return json(await purgeProject(db, hostAccess(env), member, id, confirm));
    }
  }
  if (rest === "/icon") {
    if (method === "GET") return picture(await readIcon(db, member, id), "image/png");
    if (method === "PUT") return setIcon(db, member, id, await readImage(request)).then(done);
    if (method === "DELETE") return removeIcon(db, member, id).then(done);
  }
  if (rest === "/services" && method === "POST") {
    return json({ project: await addService(db, member, id, parseServiceInput(await readJson(request))) }, 201);
  }
  const service = rest.match(/^\/services\/([0-9a-f]{16})$/)?.[1];
  if (service && method === "PATCH") {
    const change = parseServiceChange(await readJson(request));
    return json({ project: await updateService(db, member, id, service, change) });
  }
  if (service && method === "DELETE") {
    const { confirm } = ((await readJson(request)) ?? {}) as { confirm?: unknown };
    return json(await removeService(db, hostAccess(env), member, id, service, confirm));
  }
  const [, deployed, action] = rest.match(/^\/services\/([0-9a-f]{16})\/(deploy|stop|resume|logs)$/) ?? [];
  if (deployed && action === "deploy" && method === "POST") {
    return deployService(db, hostAccess(env), founders(env), member, id, deployed).then(done);
  }
  if (deployed && action === "stop" && method === "POST") {
    return stopService(db, hostAccess(env), member, id, deployed).then(done);
  }
  if (deployed && action === "resume" && method === "POST") {
    return resumeService(db, hostAccess(env), member, id, deployed).then(done);
  }
  if (deployed && action === "logs" && method === "GET") {
    const source = new URL(request.url).searchParams.get("source");
    if (!isLogSource(source)) throw new Refusal("invalid");
    // Chaque lecture appelle l'hébergeur.
    if (!(await env.CHANGE_LIMIT.limit({ key: `logs:${member.id}` })).success) throw new Refusal("too_many");
    return json({ lines: await readServiceLogs(db, hostAccess(env), member, id, deployed, source) });
  }
  const holder = rest.match(/^\/services\/([0-9a-f]{16})\/variables$/)?.[1];
  if (holder && method === "GET") {
    // Chaque lecture appelle l'hébergeur.
    if (!(await env.CHANGE_LIMIT.limit({ key: `variables:${member.id}` })).success) throw new Refusal("too_many");
    return json(await readVariables(db, hostAccess(env), member, id, holder));
  }
  if (holder && method === "PUT") {
    const variable = parseVariable(await readJson(request));
    return setVariable(db, hostAccess(env), founders(env), member, id, holder, variable).then(done);
  }
  if (holder && method === "DELETE") {
    const name = parseVariableName(await readJson(request));
    return removeVariable(db, hostAccess(env), member, id, holder, name).then(done);
  }
  if (rest === "/deployments" && method === "GET") {
    // Au-delà, l'historique se lit encore, sans redemander à l'hébergeur.
    const { success: live } = await env.CHANGE_LIMIT.limit({ key: `watch:${member.id}` });
    return json(await readDeployments(db, hostAccess(env), member, id, live));
  }
  if (rest === "/host" && method === "PUT") {
    const choice = parseHostChoice(await readJson(request));
    return json({ project: await chooseHost(db, founders(env), member, id, choice) });
  }
  if (rest === "/host" && method === "DELETE") {
    const { confirm } = ((await readJson(request)) ?? {}) as { confirm?: unknown };
    return json(await leaveProjectHost(db, hostAccess(env), member, id, confirm));
  }
  const target = rest.match(/^\/team\/(\d{5,25})$/)?.[1];
  if (target && method === "PUT") {
    const role = parseTeamRole(await readJson(request));
    return setTeamRole(db, founders(env), member, id, target, role).then(done);
  }
  if (target && method === "DELETE") return removeFromTeam(db, member, id, target).then(done);
  return null;
}

/** Compte GitHub de la personne connectée. */
async function handleGithub(request: Request, env: Env, route: string, member: Member): Promise<Response | null> {
  if (route === "GET /api/github") {
    return json({ ...(await readGithub(env.DB, member)), installUrl: env.GITHUB_INSTALL_URL });
  }
  const [, inspected, icon] = route.match(/^GET \/api\/github\/repositories\/([1-9]\d{0,14})(\/icon)?$/) ?? [];
  if (inspected) {
    // Chaque lecture appelle GitHub plusieurs fois.
    if (!(await env.CHANGE_LIMIT.limit({ key: `inspect:${member.id}` })).success) throw new Refusal("too_many");
    const key = githubKey(env);
    if (icon) {
      const path = new URL(request.url).searchParams.get("path") ?? "";
      const { type, image } = await readRepositoryIcon(env.DB, key, member, Number(inspected), path);
      return picture(image, type, 10 * 60);
    }
    return json({ detection: await inspectRepository(env.DB, key, member, Number(inspected)) });
  }
  if (route === "GET /api/github/callback") return finishGithub(request, env, member);
  if (route === "POST /api/github/connect") {
    const { url, cookie } = await startGithub(request, env, member, await readJson(request));
    return json({ url }, 200, { "Set-Cookie": cookie });
  }
  if (route === "POST /api/github/refresh") {
    const key = githubKey(env);
    return refreshGithub(env.DB, key, member).then(() => json({ ok: true }));
  }
  if (route === "DELETE /api/github") return disconnectGithub(env.DB, member).then(() => json({ ok: true }));
  return null;
}

/** Comptes d'hébergeur : celui de la personne connectée, et le compte commun. */
async function handleHosts(request: Request, env: Env, route: string, member: Member): Promise<Response | null> {
  if (route === "GET /api/hosts") return json({ hosts: await listHosts(env.DB, hostAccess(env), member) });
  const back = route.match(/^GET \/api\/([a-z]+)\/callback$/)?.[1];
  if (isHostId(back)) return finishHost(request, env, member, back);
  const opened = route.match(/^GET \/api\/hosts\/([a-z]+)\/github$/)?.[1];
  if (isHostId(opened)) {
    const shared = new URL(request.url).searchParams.get("shared") === "true";
    return redirect(await repositoryPage(env.DB, hostAccess(env), member, opened, shared), []);
  }
  const host = route.match(/^[A-Z]+ \/api\/hosts\/([a-z]+)$/)?.[1];
  if (!isHostId(host)) return null;
  if (request.method === "POST") {
    const { url, cookie } = await startHost(request, env, member, host, await readJson(request));
    return json({ url }, 200, { "Set-Cookie": cookie });
  }
  if (request.method === "DELETE") {
    return unlinkHost(env.DB, member, host, parseShared(await readJson(request))).then(() => json({ ok: true }));
  }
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
  const face = route.match(/^GET \/api\/members\/(\d{5,25})\/avatar$/)?.[1];
  if (face) return picture(await readAvatar(env.DB, face), "image/webp");
  const target = route.match(/^PATCH \/api\/members\/(\d{5,25})$/)?.[1];
  if (target) {
    const change = parseMemberChange(await readJson(request));
    return json({ member: visibleTo(member, await updateMember(env.DB, founders(env), member, target, change)) });
  }
  const response =
    (await handleGithub(request, env, route, member)) ??
    (await handleHosts(request, env, route, member)) ??
    (await handleProjects(request, env, route, member));
  if (response) return response;
  throw new Refusal("not_found");
}

export async function handleApi(
  request: Request,
  env: Env,
  later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const route = `${request.method} ${new URL(request.url).pathname}`;
  // GitHub n'a ni session ni origine : sa signature est contrôlée à la place.
  if (route === "POST /api/github/webhook") return receiveNotice(request, env, later);
  if (!isAllowedOrigin(request)) return json({ error: "origin_refused" }, 403);
  try {
    const open = await handlePublic(request, env, route);
    if (open) return open;

    const session = await readSession(env.DB, founders(env), readCookie(request, SESSION_COOKIE));
    // Un retour de GitHub ou d'un hébergeur après la fin de la session : la page de connexion, pas une erreur brute.
    if (!session && /^GET \/api\/[a-z]+\/callback$/.test(route)) return redirect("/", []);
    if (!session) throw new Refusal("unauthenticated");
    if (!isSafeMethod(request.method) && request.headers.get("X-CSRF-Token") !== session.csrfToken) {
      return json({ error: "csrf_refused" }, 403);
    }
    // La déconnexion n'est jamais freinée.
    const changes = !isSafeMethod(request.method) && route !== "POST /api/auth/logout";
    if (changes && !(await env.CHANGE_LIMIT.limit({ key: session.member.id })).success) {
      throw new Refusal("too_many");
    }
    return await handlePrivate(request, env, route, session);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.code }, STATUS[error.code]);
    throw error;
  }
}
