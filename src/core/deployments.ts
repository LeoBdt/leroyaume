import { auditStatement } from "./audit";
import { type HostAccess, hostRefusal } from "./host-accounts";
import { callHost, forgetHosting, type Hosting, leaveHost, readHosting } from "./hosting";
import {
  HostGone,
  type HostModule,
  HostRefused,
  type LogLine,
  type LogSource,
  type Place,
  type Plan,
  type Run,
  type RunStatus,
} from "./hosts/contract";
import { findMember, type Member } from "./members";
import { apply, demand, type HostChoice, load, type Project, parseHost } from "./projects";
import { Refusal, type RefusalCode } from "./refusal";
import { newId } from "./services";

/**
 * Déploiements. Le site demande, l'hébergeur construit et fait tourner. L'état affiché est toujours celui que
 * l'hébergeur a donné, relu quand quelqu'un regarde, et chaque minute tant qu'un déploiement est en cours.
 */

/** Plus long que tous les appels d'un lancement. */
const HOLD = 90_000;
/** Une réponse sert à tous ceux qui regardent le même projet. */
const FRESH = 4_000;
/** Sans nouvelle depuis ce délai, un déploiement est considéré comme perdu. */
const LOST = 60 * 60_000;
const SHOWN = 30;
const LINE_MAX = 1_000;
const MESSAGE_MAX = 200;

const ACTIVE = "('waiting', 'building', 'deploying')";
const isActive = (status: RunStatus) => status === "waiting" || status === "building" || status === "deploying";

export interface Deployment {
  id: string;
  serviceId: string;
  serviceName: string;
  status: RunStatus;
  /** `null` : lancé par un push, ou chez l'hébergeur sans passer par le site. */
  actorName: string | null;
  pushed: boolean;
  commit: string | null;
  message: string | null;
  createdAt: number;
  finishedAt: number | null;
}

/** Ce qu'un push attend, ou ce qui l'a bloqué : un refus du site, ou la CI. */
export type PushReason = RefusalCode | "ci" | "ci_closed" | "ci_failed" | "ci_timeout";

/** Un push que le site n'a pas encore déployé. */
export interface Push {
  commit: string;
  state: "waiting" | "blocked";
  reason: PushReason | null;
  at: number;
}

interface ServiceRow {
  id: string;
  name: string;
  folder: string;
  build_command: string | null;
  subdomain: string | null;
  host_id: string | null;
  host_source: string | null;
  host_url: string | null;
}

/** Texte venu d'un dépôt ou d'un programme de membre : ni couleurs de terminal, ni caractères invisibles. */
const TERMINAL = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
export const cleanLine = (text: string, max = LINE_MAX): string =>
  text
    .replace(TERMINAL, "")
    .replaceAll("\t", "  ")
    .replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, "")
    .slice(0, max);

/**
 * Ce qu'il faut dire à l'hébergeur. Un Dockerfile hors du dossier du service se construit depuis la racine du dépôt :
 * c'est de là qu'il copie ses fichiers.
 */
export function planOf(
  service: Pick<ServiceRow, "folder" | "build_command">,
  repository: string,
  branch: string,
): Plan {
  const { folder, build_command: build } = service;
  const common = { repository, branch };
  if (!build || !/^\S*dockerfile\S*$/i.test(build)) return { ...common, folder, dockerfile: null, buildCommand: build };
  const path = build.replace(/^\.?\//, "");
  const inside = folder !== "" && path.startsWith(`${folder}/`);
  return {
    ...common,
    folder: inside ? folder : "",
    dockerfile: inside ? path.slice(folder.length + 1) : path,
    buildCommand: null,
  };
}

/** Le compte qui doit faire tourner le projet, si son propriétaire a encore le droit de s'en servir. */
export async function accountOf(
  db: D1Database,
  founders: readonly string[],
  project: Project,
): Promise<Omit<Hosting, "place">> {
  if (!project.host) throw new Refusal("no_host");
  const { id: host, shared } = project.host;
  const owner = await findMember(db, founders, project.ownerId);
  if (!owner || owner.suspended) throw new Refusal("forbidden");
  const refused = await hostRefusal(db, owner, { id: host, shared });
  if (refused) throw new Refusal(refused);
  return { host, memberId: shared ? null : owner.id };
}

/** Réserve le projet le temps d'un lancement : deux clics ne créent pas deux fois la même chose. */
export async function hold(db: D1Database, projectId: string, account: Omit<Hosting, "place">): Promise<void> {
  const now = Date.now();
  const held = await db
    .prepare(
      `INSERT INTO hostings (project_id, host, member_id, busy_until) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (project_id) DO UPDATE SET busy_until = excluded.busy_until,
         host = CASE WHEN external_id IS NULL THEN excluded.host ELSE host END,
         member_id = CASE WHEN external_id IS NULL THEN excluded.member_id ELSE member_id END
       WHERE busy_until < ?5
         AND (external_id IS NULL OR (host = excluded.host AND member_id IS excluded.member_id))`,
    )
    .bind(projectId, account.host, account.memberId, now + HOLD, now)
    .run();
  if (held.meta.changes === 0) throw new Refusal("deploying");
}

/** Met un service en ligne, ou à jour, avec la dernière version de sa branche. */
export async function deployService(
  db: D1Database,
  access: HostAccess,
  founders: readonly string[],
  actor: Member,
  id: string,
  serviceId: string,
): Promise<void> {
  const { project } = await load(db, actor, id);
  const known = project.services.find((service) => service.id === serviceId);
  const entry = {
    action: "project.deploy",
    detail: { service: known?.name ?? serviceId, host: project.host?.id ?? null },
  };
  await demand(db, project.access.manage, actor, id, entry);
  if (!known) throw new Refusal("not_found");
  await launchService(db, access, founders, { id: actor.id, pushed: null }, project, known);
  // Une personne vient de lancer la dernière version : ce qui bloquait le dernier push n'a plus à être dit.
  await db.prepare("DELETE FROM pushes WHERE project_id = ? AND state = 'blocked'").bind(id).run();
}

/** Qui lance : une personne, ou un push au nom du propriétaire. `pushed` est alors le commit à mettre en ligne. */
interface Launcher {
  id: string;
  pushed: string | null;
}

/** Lance un service et l'écrit au journal. Les droits de la personne sont déjà vérifiés, pas ceux du propriétaire. */
export async function launchService(
  db: D1Database,
  access: HostAccess,
  founders: readonly string[],
  launcher: Launcher,
  project: Project,
  { id: serviceId, name }: { id: string; name: string },
): Promise<void> {
  const { id, repository, settings } = project;
  if (!repository || !settings) throw new Refusal("no_repository");
  let code: RefusalCode | null = null;
  try {
    const account = await accountOf(db, founders, project);
    await hold(db, id, account);
    try {
      await publish(db, access, launcher, project, serviceId, (service) =>
        planOf(service, repository, settings.branch),
      );
    } finally {
      await release(db, id);
    }
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    // Disparu chez l'hébergeur : on l'oublie, et le prochain lancement recrée tout.
    if (error.code === "host_gone") await db.batch(forgetHosting(db, id));
    code = error.code;
  }
  // Un push réessaie tout seul : l'attente n'est pas un échec à écrire chaque minute.
  if (!code || !launcher.pushed) {
    await auditStatement(db, {
      action: "project.deploy",
      actorId: launcher.id,
      projectId: id,
      outcome: code ? "failed" : "ok",
      detail: {
        service: name,
        host: project.host?.id ?? null,
        ...(launcher.pushed && { push: launcher.pushed.slice(0, 7) }),
        ...(code && { reason: code }),
      },
    }).run();
  }
  if (code) throw new Refusal(code);
}

/** Le temps que l'hébergeur annonce une pause ou un réveil. */
const SETTLES = 15;

/** Agit sur ce qui tourne déjà pour un service, en réservant le projet. Renvoie les versions touchées. */
async function switchService(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  serviceId: string,
  action: "project.stop" | "project.resume",
  use: (runs: Run[], module: HostModule, token: string) => Promise<string[]>,
): Promise<void> {
  const { project } = await load(db, actor, id);
  const known = project.services.find((service) => service.id === serviceId);
  const entry = { action, detail: { service: known?.name ?? serviceId } };
  await demand(db, project.access.manage, actor, id, entry);
  if (!known) throw new Refusal("not_found");
  const [hosting, row] = await Promise.all([
    readHosting(db, id),
    db.prepare("SELECT host_id FROM services WHERE id = ?").bind(serviceId).first<{ host_id: string | null }>(),
  ]);
  const [place, hostId] = [hosting?.place, row?.host_id];
  if (!hosting || !place || !hostId) throw new Refusal("not_running");
  await hold(db, id, hosting);
  try {
    const paused = action === "project.stop";
    const touched = await callHost(db, access, hosting, actor.id, async (module, token) => {
      const read = async () => (await module.readRuns(token, place, [hostId])).get(hostId) ?? [];
      const done = await use(await read(), module, token);
      // L'hébergeur annonce le changement après coup : sans attendre, le site montrerait encore l'état d'avant.
      for (let turn = 0; turn < SETTLES; turn++) {
        const late = (await read()).some((run) => done.includes(run.id) && (paused ? run.status === "ok" : run.paused));
        if (!late) break;
        await scheduler.wait(1_000);
      }
      return done;
    });
    await db.batch([
      ...touched.map((run) =>
        db
          .prepare("UPDATE deployments SET status = ? WHERE external_id = ? AND service_id = ?")
          .bind(paused ? "removed" : "ok", run, serviceId),
      ),
      auditStatement(db, { ...entry, actorId: actor.id, projectId: id, outcome: "ok" }),
    ]);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    // Plus rien à rallumer n'est pas un échec : le site redéploie à la place.
    if (error.code !== "not_running") {
      const detail = { ...entry.detail, reason: error.code };
      await auditStatement(db, { ...entry, actorId: actor.id, projectId: id, outcome: "failed", detail }).run();
    }
    throw error;
  } finally {
    await release(db, id);
  }
}

/** Éteint un service. Sa version en ligne reste chez l'hébergeur, prête à être rallumée. */
export const stopService = (db: D1Database, access: HostAccess, actor: Member, id: string, serviceId: string) =>
  switchService(db, access, actor, id, serviceId, "project.stop", async (runs, module, token) => {
    const last = runs.at(-1);
    if (last && isActive(last.status)) throw new Refusal("deploying");
    // Derrière un déploiement raté, la version d'avant tourne encore. Un programme qui a planté peut être relancé.
    const live = runs.filter((run) => run.status === "ok" || (run === last && run.status === "failed"));
    for (const run of live) {
      if (run === last && run.status === "ok") await module.pause(token, run.id);
      else await module.removeRun(token, run.id);
    }
    return live.map((run) => run.id);
  });

/** Rallume la version éteinte, sans la reconstruire. `not_running` : il n'y en a plus, il faut redéployer. */
export const resumeService = (db: D1Database, access: HostAccess, actor: Member, id: string, serviceId: string) =>
  switchService(db, access, actor, id, serviceId, "project.resume", async (runs, module, token) => {
    const last = runs.at(-1);
    if (last && isActive(last.status)) throw new Refusal("deploying");
    if (!last?.paused) throw new Refusal("not_running");
    try {
      await module.resume(token, last.id);
    } catch (error) {
      if (error instanceof HostGone || error instanceof HostRefused) throw new Refusal("not_running");
      throw error;
    }
    return [last.id];
  });

/** Libère le projet après un lancement. L'état sera relu à la prochaine visite. */
export const release = (db: D1Database, projectId: string) =>
  db.prepare("UPDATE hostings SET busy_until = 0, checked_at = 0 WHERE project_id = ?").bind(projectId).run();

const note = (db: D1Database, serviceId: string, column: "host_id" | "host_source" | "host_url", value: string) =>
  db.prepare(`UPDATE services SET ${column} = ? WHERE id = ?`).bind(value, serviceId).run();

/**
 * Le projet et le service chez l'hébergeur, créés s'ils manquent. Le projet doit être réservé. Chaque chose créée est
 * notée aussitôt : une panne au milieu ne la fait ni perdre, ni créer deux fois.
 */
export async function prepare(
  db: D1Database,
  module: HostModule,
  token: string,
  project: Pick<Project, "id" | "name">,
  service: { id: string; name: string },
): Promise<{ place: Place; hostId: string }> {
  const [hosting, row] = await Promise.all([
    readHosting(db, project.id),
    db.prepare("SELECT host_id FROM services WHERE id = ?").bind(service.id).first<{ host_id: string | null }>(),
  ]);
  let place = hosting?.place;
  if (!place) {
    place = await module.createPlace(token, project.name);
    await db
      .prepare("UPDATE hostings SET external_id = ?, environment = ? WHERE project_id = ?")
      .bind(place.project, place.environment, project.id)
      .run();
  }
  let hostId = row?.host_id;
  if (!hostId) {
    hostId = await module.createService(token, place, service.name);
    await note(db, service.id, "host_id", hostId);
  }
  return { place, hostId };
}

async function publish(
  db: D1Database,
  access: HostAccess,
  launcher: Launcher,
  project: Project,
  serviceId: string,
  plan: (service: ServiceRow) => Plan,
): Promise<void> {
  const [hosting, service, active] = await Promise.all([
    readHosting(db, project.id),
    db
      .prepare(
        `SELECT id, name, folder, build_command, subdomain, host_id, host_source, host_url
         FROM services WHERE id = ? AND project_id = ?`,
      )
      .bind(serviceId, project.id)
      .first<ServiceRow>(),
    db
      .prepare(`SELECT 1 FROM deployments WHERE service_id = ? AND status IN ${ACTIVE} AND created_at > ?`)
      .bind(serviceId, Date.now() - LOST)
      .first(),
  ]);
  if (!hosting || !service) throw new Refusal("not_found");
  if (active) throw new Refusal("deploying");
  const wanted = plan(service);
  const source = `${wanted.repository}#${wanted.branch}`;

  await callHost(db, access, hosting, launcher.id, async (module, token) => {
    const { place, hostId } = await prepare(db, module, token, project, service);
    await module.configure(token, place, hostId, wanted);
    if (service.subdomain && !service.host_url) {
      await note(db, service.id, "host_url", await module.expose(token, place, hostId));
    }
    let run: string | null = null;
    if (service.host_source === source) run = await module.launch(token, place, hostId, launcher.pushed);
    else {
      await module.connect(token, place, hostId, wanted);
      await note(db, service.id, "host_source", source);
    }
    await db
      .prepare(
        `INSERT INTO deployments (id, project_id, service_id, external_id, status, actor_id, commit_id, pushed, created_at)
         VALUES (?, ?, ?, ?, 'waiting', ?, ?, ?, ?)`,
      )
      .bind(
        newId(),
        project.id,
        service.id,
        run,
        launcher.pushed ? null : launcher.id,
        // Sans identifiant, c'est l'hébergeur qui dira quel commit il a pris.
        run ? launcher.pushed : null,
        launcher.pushed ? 1 : 0,
        Date.now(),
      )
      .run();
  });
}

interface Known {
  id: string;
  service_id: string;
  external_id: string | null;
  status: RunStatus;
  commit_id: string | null;
}

/** Ce qu'il faut écrire pour que l'historique d'un service dise la même chose que l'hébergeur. */
function reconcile(db: D1Database, projectId: string, serviceId: string, runs: Run[], known: Known[]) {
  const statements: D1PreparedStatement[] = [];
  const mine = known.filter((row) => row.service_id === serviceId);
  // Brancher un dépôt lance un déploiement sans donner son identifiant : le premier inconnu est celui-là.
  const nameless = mine.filter((row) => row.external_id === null && isActive(row.status));
  const now = Date.now();
  for (const run of runs) {
    const same = mine.find((row) => row.external_id === run.id);
    const row = same ?? nameless.shift();
    const commit = run.commit?.slice(0, 40) ?? null;
    const message = run.message ? cleanLine(run.message.split("\n")[0] ?? "", MESSAGE_MAX) : null;
    if (!row) {
      // Trouvé après coup : sa durée n'est pas connue.
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO deployments
               (id, project_id, service_id, external_id, status, commit_id, commit_message, created_at)
             SELECT ?, ?, id, ?, ?, ?, ?, ? FROM services WHERE id = ?`,
          )
          .bind(newId(), projectId, run.id, run.status, commit, message, run.at, serviceId),
      );
      continue;
    }
    // Un échec remplacé par une nouvelle version reste un échec dans l'historique.
    const status = row.status === "failed" && run.status === "removed" ? "failed" : run.status;
    if (same && row.status === status && row.commit_id === commit) continue;
    statements.push(
      db
        .prepare(
          `UPDATE OR IGNORE deployments SET external_id = ?, status = ?, commit_id = ?, commit_message = ?,
             finished_at = CASE WHEN ? THEN NULL ELSE coalesce(finished_at, ?) END WHERE id = ?`,
        )
        .bind(run.id, status, commit, message, isActive(status) ? 1 : 0, now, row.id),
    );
  }
  return statements;
}

/** Relit l'état chez l'hébergeur, sauf si quelqu'un vient de le faire. */
async function refresh(db: D1Database, access: HostAccess, projectId: string, actorId: string, fresh = FRESH) {
  const now = Date.now();
  const claimed = await db
    .prepare("UPDATE hostings SET checked_at = ? WHERE project_id = ? AND external_id IS NOT NULL AND checked_at < ?")
    .bind(now, projectId, now - fresh)
    .run();
  if (claimed.meta.changes === 0) return;
  const [hosting, services, known] = await Promise.all([
    readHosting(db, projectId),
    db
      .prepare("SELECT id, host_id FROM services WHERE project_id = ? AND host_id IS NOT NULL")
      .bind(projectId)
      .all<{ id: string; host_id: string }>(),
    db
      .prepare(
        `SELECT id, service_id, external_id, status, commit_id FROM deployments
         WHERE project_id = ? ORDER BY created_at DESC LIMIT 200`,
      )
      .bind(projectId)
      .all<Known>(),
  ]);
  const place = hosting?.place;
  if (!place || services.results.length === 0) return;
  const runs = await callHost(db, access, hosting, actorId, (module, token) =>
    module.readRuns(
      token,
      place,
      services.results.map(({ host_id: hostId }) => hostId),
    ),
  );
  const statements = services.results.flatMap(({ id, host_id: hostId }) =>
    reconcile(db, projectId, id, runs.get(hostId) ?? [], known.results),
  );
  if (statements.length > 0) await db.batch(statements);
}

/** L'historique du projet. `problem` : l'hébergeur n'a pas pu être relu, et pourquoi. */
export async function readDeployments(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  live = true,
): Promise<{ deployments: Deployment[]; problem: RefusalCode | null; push: Push | null }> {
  const { project } = await load(db, actor, id);
  if (!project.access.details) throw new Refusal("forbidden");
  let problem: RefusalCode | null = null;
  if (live) {
    await refresh(db, access, id, actor.id).catch((error) => {
      if (!(error instanceof Refusal)) throw error;
      problem = error.code;
    });
  }
  const [{ results }, push] = await Promise.all([
    db
      .prepare(
        `SELECT d.id, d.service_id AS serviceId, s.name AS serviceName, d.status, m.display_name AS actorName, d.pushed,
         d.commit_id AS "commit", d.commit_message AS message, d.created_at AS createdAt, d.finished_at AS finishedAt
       FROM deployments d JOIN services s ON s.id = d.service_id LEFT JOIN members m ON m.id = d.actor_id
       WHERE d.project_id = ? ORDER BY d.created_at DESC, d.rowid DESC LIMIT ${SHOWN}`,
      )
      .bind(id)
      .all<Omit<Deployment, "pushed"> & { pushed: number }>(),
    project.settings?.autoDeploy
      ? db
          .prepare(`SELECT commit_id AS "commit", state, reason, pushed_at AS at FROM pushes WHERE project_id = ?`)
          .bind(id)
          .first<Push>()
      : null,
  ]);
  return { deployments: results.map((row) => ({ ...row, pushed: row.pushed === 1 })), problem, push };
}

export const isLogSource = (value: unknown): value is LogSource => value === "build" || value === "run";

/** Les dernières lignes d'un service, lues chez l'hébergeur. Rien n'en est gardé. */
export async function readServiceLogs(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  serviceId: string,
  source: LogSource,
): Promise<LogLine[]> {
  const { project } = await load(db, actor, id);
  if (!project.access.details) throw new Refusal("forbidden");
  const hosting = await readHosting(db, id);
  // Le journal d'exécution est celui de la version en ligne, même si la suivante se construit ou a échoué.
  const row = await db
    .prepare(
      `SELECT external_id FROM deployments WHERE project_id = ? AND service_id = ? AND external_id IS NOT NULL
       ORDER BY ${source === "run" ? "status = 'ok' DESC," : ""} created_at DESC LIMIT 1`,
    )
    .bind(id, serviceId)
    .first<{ external_id: string }>();
  if (!hosting?.place || !row) return [];
  const lines = await callHost(db, access, hosting, actor.id, (module, token) =>
    module.readLogs(token, row.external_id, source),
  );
  return lines.map((line) => ({ ...line, text: cleanLine(line.text) }));
}

export function parseHostChoice(input: unknown): HostChoice {
  const choice = parseHost(input);
  if (!choice) throw new Refusal("invalid");
  return choice;
}

/** Choisit où le projet tournera. Une fois créé chez un hébergeur, il faut d'abord l'en retirer. */
export async function chooseHost(
  db: D1Database,
  founders: readonly string[],
  actor: Member,
  id: string,
  choice: HostChoice,
): Promise<Project> {
  const current = await load(db, actor, id);
  const entry = { action: "project.host", detail: { host: choice.id, shared: choice.shared } };
  await demand(db, current.project.access.own, actor, id, entry);
  if ((await readHosting(db, id))?.place) throw new Refusal("host_running");
  await accountOf(db, founders, { ...current.project, host: choice });
  await apply(db, actor, current, entry, { host: choice.id, host_shared: choice.shared ? 1 : 0 });
  return (await load(db, actor, id)).project;
}

/** Supprime le projet chez son hébergeur, avec ses variables. Sa fiche reste sur le site. */
export async function leaveProjectHost(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  confirmation: unknown,
): Promise<{ left: boolean }> {
  const { project } = await load(db, actor, id);
  const entry = { action: "project.host.leave", detail: { host: project.host?.id ?? null } };
  await demand(db, project.access.own, actor, id, entry);
  if (confirmation !== project.name) throw new Refusal("invalid");
  const left = await leaveHost(db, access, id, actor.id);
  await db.batch([
    ...forgetHosting(db, id),
    auditStatement(db, {
      ...entry,
      actorId: actor.id,
      projectId: id,
      outcome: "ok",
      detail: { ...entry.detail, left },
    }),
  ]);
  return { left };
}

/** Travail régulier : suit les déploiements que personne ne regarde, et finit d'effacer les projets expirés. */
export async function tidy(db: D1Database, access: HostAccess, trashedBefore: number): Promise<void> {
  const now = Date.now();
  await db
    .prepare(`UPDATE deployments SET status = 'failed', finished_at = ? WHERE status IN ${ACTIVE} AND created_at < ?`)
    .bind(now, now - LOST)
    .run();
  const { results: active } = await db
    .prepare(
      `SELECT h.project_id, p.owner_id FROM hostings h JOIN projects p ON p.id = h.project_id
       WHERE EXISTS (SELECT 1 FROM deployments d WHERE d.project_id = h.project_id AND d.status IN ${ACTIVE})
       ORDER BY h.checked_at LIMIT 4`,
    )
    .all<{ project_id: string; owner_id: string }>();
  for (const { project_id: id, owner_id: owner } of active) {
    await refresh(db, access, id, owner, 30_000).catch(reportFailure);
  }
  const { results: expired } = await db
    .prepare(
      `SELECT p.id, p.name, p.owner_id FROM projects p JOIN hostings h ON h.project_id = p.id
       WHERE p.deleted_at <= ? AND h.external_id IS NOT NULL ORDER BY h.checked_at LIMIT 2`,
    )
    .bind(trashedBefore)
    .all<{ id: string; name: string; owner_id: string }>();
  for (const { id, name, owner_id: owner } of expired) {
    // Passe en dernier s'il échoue : un projet bloqué n'empêche pas les autres de partir.
    await db.prepare("UPDATE hostings SET checked_at = ? WHERE project_id = ?").bind(now, id).run();
    try {
      const left = await leaveHost(db, access, id, owner);
      await db.batch([
        auditStatement(db, {
          actorId: owner,
          action: "project.expire",
          projectId: id,
          outcome: "ok",
          detail: { name, left },
        }),
        db.prepare("DELETE FROM projects WHERE id = ? AND deleted_at <= ?").bind(id, trashedBefore),
      ]);
    } catch (error) {
      reportFailure(error);
    }
  }
}

const reportFailure = (error: unknown) =>
  console.error("tidy_failed", error instanceof Refusal ? error.code : error instanceof Error ? error.name : "unknown");
