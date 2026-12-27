import { type Activity, type AuditEntry, auditStatement, type Guard, listProjectActivity } from "./audit";
import { linkRepository } from "./github";
import { type HostAccess, hostRefusal, USABLE_ACCOUNT } from "./host-accounts";
import { leaveHost, readHosting } from "./hosting";
import { HOST_MODULES, type HostId, isHostId } from "./hosts";
import { findMember, type Member } from "./members";
import {
  type Access,
  accessOf,
  cleanBranch,
  cleanRepository,
  cleanText,
  DESCRIPTION_MAX,
  isTeamRole,
  NAME_MAX,
  type ProjectRole,
  type TeamRole,
  TRASH_DAYS,
} from "./project-rules";
import { Refusal } from "./refusal";
import {
  catchUpServices,
  insertService,
  newId,
  parseServices,
  readServices,
  SELECT_SERVICES,
  type Service,
  type ServiceInput,
} from "./services";

/** Comment le projet se met en ligne, pour tous ses services. */
export interface ProjectSettings {
  branch: string;
  /** Déploie à chaque push sur la branche. */
  autoDeploy: boolean;
  /** Attend que GitHub Actions réussisse avant de déployer un push. */
  waitCi: boolean;
  previews: boolean;
  announce: boolean;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Version de son icône, ou `null` : ses initiales en tiennent lieu. */
  icon: string | null;
  /** Au moins un, le principal en premier. */
  services: [Service, ...Service[]];
  private: boolean;
  ownerId: string;
  ownerName: string;
  createdAt: number;
  updatedAt: number;
  /** Date de mise à la corbeille. */
  deletedAt: number | null;
  /** Rôle de la personne qui regarde, si elle est dans l'équipe. */
  role: ProjectRole | null;
  access: Access;
  /** Où il tourne, ou `null` tant qu'aucun hébergeur n'est choisi. */
  host: HostChoice | null;
  /** Absent si la personne ne voit que la fiche de base. */
  repository?: string | null;
  /** Absents dans le même cas. */
  settings?: ProjectSettings;
  /** Quelque chose existe pour lui chez son hébergeur. */
  hosted?: boolean;
  /** Où ouvrir le dépôt à l'application GitHub de son hébergeur. */
  installUrl?: string | null;
}

export interface TeamMember {
  id: string;
  displayName: string;
  username: string;
  role: ProjectRole;
}

export interface ProjectDetails {
  project: Project;
  team: TeamMember[];
  activity: Activity[];
}

export interface ProjectInput extends ProjectSettings {
  name: string;
  description: string;
  repository: string | null;
  private: boolean;
}

/** Un hébergeur, et le compte qui s'en charge : celui du propriétaire, ou le compte commun du Royaume. */
export interface HostChoice {
  id: HostId;
  shared: boolean;
}

interface Row {
  id: string;
  name: string;
  description: string;
  services: string;
  icon: string | null;
  repository: string | null;
  private: number;
  owner_id: string;
  owner_name: string;
  revision: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  branch: string;
  auto_deploy: number;
  wait_ci: number;
  previews: number;
  announce: number;
  team_role: TeamRole | null;
  host: string | null;
  host_shared: number;
  hosted: number;
}

const SELECT = `SELECT p.*, o.display_name AS owner_name, ${SELECT_SERVICES} AS services,
    (SELECT i.version FROM project_icons i WHERE i.project_id = p.id) AS icon,
    (SELECT t.role FROM project_members t WHERE t.project_id = p.id AND t.member_id = ?1) AS team_role,
    EXISTS (SELECT 1 FROM hostings h WHERE h.project_id = p.id AND h.external_id IS NOT NULL) AS hosted
  FROM projects p JOIN members o ON o.id = p.owner_id`;

export const trashLimit = () => Date.now() - TRASH_DAYS * 24 * 60 * 60 * 1000;

/**
 * Efface les projets restés trop longtemps dans la corbeille, ce qui libère leur adresse. Un projet qui tourne encore
 * chez un hébergeur attend d'en être retiré : le travail régulier s'en charge.
 */
export const purgeExpired = (db: D1Database) =>
  db
    .prepare(
      `DELETE FROM projects WHERE deleted_at IS NOT NULL AND deleted_at <= ?
         AND NOT EXISTS (SELECT 1 FROM hostings h WHERE h.project_id = projects.id AND h.external_id IS NOT NULL)`,
    )
    .bind(trashLimit());

function toProject(row: Row, viewer: Member): Project {
  const role = row.owner_id === viewer.id ? "proprietaire" : row.team_role;
  const access = accessOf(role, viewer.permissions, {
    private: row.private === 1,
    deleted: row.deleted_at !== null,
  });
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    services: readServices(row.services, access.details),
    private: row.private === 1,
    ownerId: row.owner_id,
    ownerName: row.owner_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    role,
    access,
    host: isHostId(row.host) ? { id: row.host, shared: row.host_shared === 1 } : null,
    ...(access.details && {
      repository: row.repository,
      hosted: row.hosted === 1,
      installUrl: isHostId(row.host) ? HOST_MODULES[row.host].installUrl : null,
      settings: {
        branch: row.branch,
        autoDeploy: row.auto_deploy === 1,
        waitCi: row.wait_ci === 1,
        previews: row.previews === 1,
        announce: row.announce === 1,
      },
    }),
  };
}

/** Projets que la personne a le droit de voir, y compris ceux de la corbeille qu'elle peut restaurer. */
export async function listProjects(db: D1Database, viewer: Member): Promise<Project[]> {
  const results = await db.batch<Row>([
    purgeExpired(db),
    ...catchUpServices(db),
    db
      .prepare(`${SELECT} WHERE p.deleted_at IS NULL OR p.deleted_at > ?2 ORDER BY p.updated_at DESC`)
      .bind(viewer.id, trashLimit()),
  ]);
  return (results.at(-1)?.results ?? []).map((row) => toProject(row, viewer)).filter((project) => project.access.view);
}

/** Un projet qu'on n'a pas le droit de voir et un projet qui n'existe pas donnent la même réponse. */
export async function load(
  db: D1Database,
  viewer: Member,
  id: string,
): Promise<{ project: Project; revision: string }> {
  const row = await db
    .prepare(`${SELECT} WHERE p.id = ?2 AND (p.deleted_at IS NULL OR p.deleted_at > ?3)`)
    .bind(viewer.id, id, trashLimit())
    .first<Row>();
  if (!row) throw new Refusal("not_found");
  const project = toProject(row, viewer);
  if (!project.access.view) throw new Refusal("not_found");
  return { project, revision: row.revision };
}

export async function readProject(db: D1Database, viewer: Member, id: string): Promise<ProjectDetails> {
  const { project } = await load(db, viewer, id);
  if (!project.access.details) return { project, team: [], activity: [] };
  const [{ results }, activity] = await Promise.all([
    db
      .prepare(
        `SELECT m.id, m.display_name AS displayName, m.username, 'proprietaire' AS role, 0 AS added_at
         FROM projects p JOIN members m ON m.id = p.owner_id WHERE p.id = ?1
         UNION ALL
         SELECT m.id, m.display_name, m.username, t.role, t.added_at
         FROM project_members t JOIN members m ON m.id = t.member_id WHERE t.project_id = ?1
         ORDER BY added_at`,
      )
      .bind(id)
      .all<TeamMember & { added_at: number }>(),
    listProjectActivity(db, viewer.id, id),
  ]);
  return { project, team: results.map(({ added_at: _added, ...member }) => member), activity };
}

const COLUMNS: Record<keyof ProjectInput, string> = {
  name: "name",
  description: "description",
  repository: "repository",
  private: "private",
  branch: "branch",
  autoDeploy: "auto_deploy",
  waitCi: "wait_ci",
  previews: "previews",
  announce: "announce",
};

/** Colonnes et valeurs à écrire, telles que la base les attend. */
const toColumns = (change: Partial<ProjectInput>): Record<string, string | number | null> =>
  Object.fromEntries(
    Object.entries(change).map(([key, value]) => [
      COLUMNS[key as keyof ProjectInput],
      typeof value === "boolean" ? Number(value) : value,
    ]),
  );

const SWITCHES = ["private", "autoDeploy", "waitCi", "previews", "announce"] as const;
const isSwitch = (key: string): key is (typeof SWITCHES)[number] => (SWITCHES as readonly string[]).includes(key);

/** Vérifie la forme d'un projet, ou d'une partie de ses champs. Tout champ inconnu est refusé. */
export function parseProjectChange(input: unknown): Partial<ProjectInput> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Refusal("invalid");
  const change: Partial<ProjectInput> = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "name" || key === "description") {
      const text = cleanText(value, key === "name" ? 2 : 0, key === "name" ? NAME_MAX : DESCRIPTION_MAX);
      if (text === null) throw new Refusal("invalid");
      change[key] = text;
    } else if (isSwitch(key) && typeof value === "boolean") change[key] = value;
    else if (key === "branch") {
      const branch = cleanBranch(value);
      if (branch === null) throw new Refusal("invalid");
      change.branch = branch;
    } else if (key === "repository") {
      const repository = value === null ? null : cleanRepository(value);
      if (repository === null && value !== null) throw new Refusal("invalid");
      change.repository = repository;
    } else throw new Refusal("invalid");
  }
  if (Object.keys(change).length === 0) throw new Refusal("invalid");
  return change;
}

/** Un projet à créer, avec ses services. */
export type NewProject = ProjectInput & { services: ServiceInput[]; host: HostChoice | null };

export function parseHost(input: unknown): HostChoice | null {
  if (input === undefined || input === null) return null;
  const { id, shared, ...rest } = input as { id?: unknown; shared?: unknown };
  if (!isHostId(id) || typeof shared !== "boolean" || Object.keys(rest).length > 0) throw new Refusal("invalid");
  return { id, shared };
}

export function parseProjectInput(input: unknown): NewProject {
  const { services, host, ...card } = (input ?? {}) as { services?: unknown; host?: unknown };
  const { name, ...rest } = parseProjectChange(card);
  if (name === undefined) throw new Refusal("invalid");
  return {
    description: "",
    repository: null,
    private: false,
    branch: "main",
    autoDeploy: true,
    waitCi: true,
    previews: true,
    announce: true,
    ...rest,
    name,
    services: parseServices(services),
    host: parseHost(host),
  };
}

/** Exécute un lot. Une adresse est unique dans la base : deux demandes simultanées ne peuvent pas l'obtenir. */
async function run(db: D1Database, statements: D1PreparedStatement[]): Promise<D1Result[]> {
  try {
    return await db.batch(statements);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("services.subdomain")) throw new Refusal("subdomain_taken");
    if (message.includes("services.name")) throw new Refusal("service_name_taken");
    throw error;
  }
}

const logRefusal = (db: D1Database, entry: Omit<AuditEntry, "outcome">, reason: string) =>
  auditStatement(db, { ...entry, outcome: "refused", detail: { ...entry.detail, reason } }).run();

export async function createProject(db: D1Database, actor: Member, input: NewProject): Promise<Project> {
  const id = newId();
  const entry = { actorId: actor.id, action: "project.create" };
  if (!actor.permissions.includes("projects.create")) {
    await logRefusal(db, entry, "forbidden");
    throw new Refusal("forbidden");
  }
  const link = await linkRepository(db, actor, input.repository);
  if (!link) {
    await logRefusal(db, entry, "repository_unavailable");
    throw new Refusal("repository_unavailable");
  }
  const { services, host, ...card } = input;
  const refused = host && (await hostRefusal(db, actor, host));
  if (refused) {
    await logRefusal(db, { ...entry, detail: { host: host.id, shared: host.shared } }, refused);
    throw new Refusal(refused);
  }
  const revision = crypto.randomUUID();
  // La limite est comptée dans la même requête : deux créations simultanées ne la dépassent pas. La corbeille
  // compte aussi, sinon créer puis supprimer en boucle bloquerait autant d'adresses qu'on veut.
  const now = Date.now();
  const columns = Object.entries({
    ...toColumns(card),
    host: host?.id ?? null,
    host_shared: host?.shared ? 1 : 0,
    kind: services[0]?.kind ?? null,
    ...link,
    id,
    owner_id: actor.id,
    revision,
    services_revision: revision,
    created_at: now,
    updated_at: now,
  });
  const [, written] = await run(db, [
    purgeExpired(db),
    db
      .prepare(
        `INSERT INTO projects (${columns.map(([column]) => column).join(", ")})
         SELECT ${columns.map(() => "?").join(", ")}
         WHERE EXISTS (SELECT 1 FROM members WHERE id = ? AND revision = ?)
           AND (? OR (SELECT count(*) FROM projects WHERE owner_id = ?) < ?)
           AND (? IS NULL OR EXISTS (${USABLE_ACCOUNT}))`,
      )
      .bind(
        ...columns.map(([, value]) => value),
        actor.id,
        actor.revision,
        actor.founder ? 1 : 0,
        actor.id,
        actor.projectLimit,
        host?.id ?? null,
        host?.id ?? null,
        host?.shared ? null : actor.id,
      ),
    auditStatement(db, { ...entry, projectId: id, outcome: "ok" }, { table: "projects", id, revision }),
    ...services.map((service) => insertService(db, service, { id, revision })),
  ]);
  if (written?.meta.changes !== 1) {
    const row = await db
      .prepare("SELECT count(*) AS n FROM projects WHERE owner_id = ?")
      .bind(actor.id)
      .first<{ n: number }>();
    throw new Refusal(!actor.founder && (row?.n ?? 0) >= actor.projectLimit ? "limit_reached" : "conflict");
  }
  return (await load(db, actor, id)).project;
}

/**
 * Applique un changement à un projet, avec sa ligne de journal. Rien ne s'écrit si le projet, son équipe ou les
 * droits de la personne ont changé depuis la lecture : la première requête pose la nouvelle révision, et les
 * suivantes ne font rien sans elle.
 */
export async function apply(
  db: D1Database,
  actor: Member,
  current: { project: Project; revision: string },
  entry: Pick<AuditEntry, "action" | "detail">,
  set: Record<string, string | number | null> = {},
  then: (guard: Guard, applied: string) => D1PreparedStatement[] = () => [],
): Promise<void> {
  const { id } = current.project;
  const guard: Guard = { table: "projects", id, revision: crypto.randomUUID() };
  const columns = Object.entries({
    ...set,
    revision: guard.revision,
    services_revision: guard.revision,
    updated_at: Date.now(),
  });
  const applied = "EXISTS (SELECT 1 FROM projects WHERE id = ? AND revision = ?)";
  const [written] = await run(db, [
    db
      .prepare(
        `UPDATE projects SET ${columns.map(([column]) => `${column} = ?`).join(", ")}
         WHERE id = ? AND revision = ? AND EXISTS (SELECT 1 FROM members WHERE id = ? AND revision = ?)`,
      )
      .bind(...columns.map(([, value]) => value), id, current.revision, actor.id, actor.revision),
    auditStatement(db, { ...entry, actorId: actor.id, projectId: id, outcome: "ok" }, guard),
    ...then(guard, applied),
  ]);
  if (written?.meta.changes !== 1) throw new Refusal("conflict");
}

/** Refuse et l'écrit dans le journal si la condition n'est pas remplie. */
export async function demand(
  db: D1Database,
  allowed: boolean,
  actor: Member,
  projectId: string,
  entry: Pick<AuditEntry, "action" | "detail">,
  code: "forbidden" | "owner_protected" | "own_rights" | "repository_unavailable" = "forbidden",
): Promise<void> {
  if (allowed) return;
  await logRefusal(db, { ...entry, actorId: actor.id, projectId }, code);
  throw new Refusal(code);
}

export async function updateProject(
  db: D1Database,
  actor: Member,
  id: string,
  change: Partial<ProjectInput>,
): Promise<Project> {
  const current = await load(db, actor, id);
  const { access } = current.project;
  const { name, description, repository, private: isPrivate, ...managed } = change;
  const card = [name, description, repository].some((value) => value !== undefined);
  const entry = { action: "project.update", detail: { fields: Object.keys(change) } };
  const allowed =
    (!card || access.edit) &&
    (Object.keys(managed).length === 0 || access.manage) &&
    (isPrivate === undefined || access.own);
  await demand(db, allowed, actor, id, entry);
  // Un dépôt n'est rattaché que par quelqu'un qui peut y écrire : le site le déploiera avec ses propres accès.
  const link = repository === undefined ? {} : await linkRepository(db, actor, repository);
  await demand(db, link !== null, actor, id, entry, "repository_unavailable");
  await apply(db, actor, current, entry, { ...toColumns(change), ...link });
  return (await load(db, actor, id)).project;
}

export function parseTeamRole(input: unknown): TeamRole {
  const role = (input as { role?: unknown } | null)?.role;
  if (!isTeamRole(role)) throw new Refusal("invalid");
  return role;
}

/** Ajoute quelqu'un à l'équipe ou change son rôle. */
export async function setTeamRole(
  db: D1Database,
  founders: readonly string[],
  actor: Member,
  id: string,
  memberId: string,
  role: TeamRole,
): Promise<void> {
  const current = await load(db, actor, id);
  const entry = { action: "project.team.set", detail: { member: memberId, teamRole: role } };
  await demand(db, current.project.access.manage, actor, id, entry);
  await demand(db, memberId !== current.project.ownerId, actor, id, entry, "owner_protected");
  await demand(db, memberId !== actor.id, actor, id, entry, "own_rights");
  if (!(await findMember(db, founders, memberId))) throw new Refusal("not_found");
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db
      .prepare(
        `INSERT INTO project_members (project_id, member_id, role, added_at) SELECT ?, ?, ?, ? WHERE ${applied}
         ON CONFLICT (project_id, member_id) DO UPDATE SET role = excluded.role`,
      )
      .bind(id, memberId, role, Date.now(), id, guard.revision),
  ]);
}

/** Retire quelqu'un de l'équipe. Chacun peut aussi quitter un projet de lui-même. */
export async function removeFromTeam(db: D1Database, actor: Member, id: string, memberId: string): Promise<void> {
  const current = await load(db, actor, id);
  const { access, ownerId, role, deletedAt } = current.project;
  const entry = { action: "project.team.remove", detail: { member: memberId } };
  await demand(db, memberId !== ownerId, actor, id, entry, "owner_protected");
  const leaving = memberId === actor.id && role !== null && deletedAt === null;
  await demand(db, access.manage || leaving, actor, id, entry);
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db
      .prepare(`DELETE FROM project_members WHERE project_id = ? AND member_id = ? AND ${applied}`)
      .bind(id, memberId, id, guard.revision),
  ]);
}

export function parseNewOwner(input: unknown): string {
  const owner = (input as { owner?: unknown } | null)?.owner;
  if (typeof owner !== "string" || !/^\d{5,25}$/.test(owner)) throw new Refusal("invalid");
  return owner;
}

/** Cède le projet à quelqu'un de l'équipe. L'ancien propriétaire y reste comme Gérant. */
export async function transferProject(
  db: D1Database,
  founders: readonly string[],
  actor: Member,
  id: string,
  newOwnerId: string,
): Promise<void> {
  const current = await load(db, actor, id);
  const entry = { action: "project.transfer", detail: { member: newOwnerId } };
  await demand(db, current.project.access.own, actor, id, entry);
  // Il tourne sur le compte de l'ancien propriétaire, qui continuerait de payer : il faut d'abord l'en retirer.
  const hosting = await readHosting(db, id);
  if (hosting?.place && hosting.memberId !== null) throw new Refusal("host_running");
  const [heir, place] = await Promise.all([
    findMember(db, founders, newOwnerId),
    db
      .prepare(
        `SELECT (SELECT count(*) FROM projects WHERE owner_id = ?2 AND (deleted_at IS NULL OR deleted_at > ?3)) AS owned
         FROM project_members WHERE project_id = ?1 AND member_id = ?2`,
      )
      .bind(id, newOwnerId, trashLimit())
      .first<{ owned: number }>(),
  ]);
  if (!heir || !place || heir.suspended) throw new Refusal("not_found");
  if (!heir.founder && place.owned >= heir.projectLimit) throw new Refusal("limit_reached");
  await apply(db, actor, current, entry, { owner_id: newOwnerId }, (guard, applied) => [
    db
      .prepare(`DELETE FROM project_members WHERE project_id = ? AND member_id = ? AND ${applied}`)
      .bind(id, newOwnerId, id, guard.revision),
    db
      .prepare(
        `INSERT INTO project_members (project_id, member_id, role, added_at) SELECT ?, ?, 'gerant', ? WHERE ${applied}`,
      )
      .bind(id, current.project.ownerId, Date.now(), id, guard.revision),
  ]);
}

/** Met à la corbeille. L'adresse reste prise, et le projet se restaure pendant 7 jours. */
export async function trashProject(db: D1Database, actor: Member, id: string): Promise<void> {
  const current = await load(db, actor, id);
  const entry = { action: "project.trash" };
  await demand(db, current.project.access.remove, actor, id, entry);
  if (current.project.deletedAt === null) await apply(db, actor, current, entry, { deleted_at: Date.now() });
}

export async function restoreProject(db: D1Database, actor: Member, id: string): Promise<Project> {
  const current = await load(db, actor, id);
  const entry = { action: "project.restore" };
  await demand(db, current.project.access.remove, actor, id, entry);
  if (current.project.deletedAt !== null) await apply(db, actor, current, entry, { deleted_at: null });
  return (await load(db, actor, id)).project;
}

/** Efface pour de bon un projet de la corbeille. Son nom doit être redonné : rien ne permet de revenir en arrière. */
export async function purgeProject(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  confirmation: unknown,
): Promise<{ left: boolean }> {
  const current = await load(db, actor, id);
  const { access: rights, name, deletedAt } = current.project;
  // Le nom est gardé dans le journal, puisque le projet n'y sera plus pour le donner.
  const entry = { action: "project.purge", detail: { name } };
  await demand(db, rights.remove, actor, id, entry);
  if (deletedAt === null || confirmation !== name) throw new Refusal("invalid");
  // Chez l'hébergeur d'abord : une fois la fiche effacée, plus rien ne dirait ce qui reste à supprimer.
  const left = await leaveHost(db, access, id, actor.id);
  await apply(db, actor, current, { ...entry, detail: { ...entry.detail, ...(left && { left }) } }, {}, (guard) => [
    db.prepare("DELETE FROM projects WHERE id = ? AND revision = ?").bind(id, guard.revision),
  ]);
  return { left };
}
