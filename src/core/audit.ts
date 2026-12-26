/** Journal d'audit. On n'y écrit jamais de secret ni de valeur de variable d'environnement. */

export interface AuditEntry {
  actorId: string;
  action: string;
  outcome: "ok" | "refused" | "failed";
  projectId?: string;
  detail?: Record<string, unknown>;
}

export interface Activity {
  id: number;
  at: string;
  actorId: string;
  actorName: string | null;
  viaAgent: string | null;
  action: string;
  projectId: string | null;
  projectName: string | null;
  outcome: AuditEntry["outcome"];
  detail: Record<string, unknown> | null;
}

/** Élément modifié dans le lot, avec la révision que ce changement vient de lui donner. */
export interface Guard<Revision = string> {
  table: keyof typeof GUARDED;
  id: string;
  revision: Revision;
}

/** Où lire l'identifiant et la révision de chaque élément. */
const GUARDED = {
  members: "id = ? AND revision = ?",
  projects: "id = ? AND revision = ?",
  github_accounts: "member_id = ? AND synced_at = ?",
};

/**
 * Requête qui écrit une ligne. Avec un élément modifié, la ligne ne s'écrit que si le changement qu'elle
 * raconte a bien eu lieu dans le même lot.
 */
export function auditStatement(db: D1Database, entry: AuditEntry, guard?: Guard<string | number>): D1PreparedStatement {
  const detail = entry.detail ? JSON.stringify(entry.detail) : null;
  const values = [entry.actorId, entry.action, entry.outcome, entry.projectId ?? null, detail];
  const insert = "INSERT INTO audit_log (actor_id, action, outcome, project_id, detail)";
  if (!guard) return db.prepare(`${insert} VALUES (?, ?, ?, ?, ?)`).bind(...values);
  return db
    .prepare(`${insert} SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM ${guard.table} WHERE ${GUARDED[guard.table]})`)
    .bind(...values, guard.id, guard.revision);
}

/** Détails qui révèlent les droits d'une personne : réservés à qui gère les droits. */
const RIGHTS_DETAILS = ["role", "permissions", "projectLimit"];

function readDetail(stored: string | null, showRights: boolean): Activity["detail"] {
  if (!stored) return null;
  const detail = JSON.parse(stored) as Record<string, unknown>;
  if (showRights || !RIGHTS_DETAILS.some((key) => key in detail)) return detail;
  const visible = Object.entries(detail).filter(([key]) => !RIGHTS_DETAILS.includes(key));
  return { ...Object.fromEntries(visible), hidden: true };
}

export interface ActivityQuery {
  viewerId: string;
  showRights: boolean;
  /** Sans ce droit, un projet privé dont on ne fait pas partie reste caché, jusqu'à son nom. */
  showPrivateProjects: boolean;
  /** Ne renvoie que les lignes plus anciennes que celle-ci. */
  before?: number | undefined;
  outcome?: AuditEntry["outcome"] | undefined;
}

export const ACTIVITY_PAGE = 50;

interface Row extends Omit<Activity, "detail"> {
  detail: string | null;
  private: number | null;
  inTeam: number;
}

const SELECT = `SELECT a.id, a.at, a.actor_id AS actorId, m.display_name AS actorName, a.via_agent AS viaAgent,
    a.action, a.outcome, a.detail, a.project_id AS projectId, p.name AS projectName, p.private,
    (p.owner_id = ?1 OR EXISTS (SELECT 1 FROM project_members t WHERE t.project_id = p.id AND t.member_id = ?1)) AS inTeam
  FROM audit_log a LEFT JOIN members m ON m.id = a.actor_id LEFT JOIN projects p ON p.id = a.project_id`;

function toActivity(row: Row, query: Pick<ActivityQuery, "showRights" | "showPrivateProjects">): Activity {
  const { private: isPrivate, inTeam, detail: stored, ...entry } = row;
  const detail = readDetail(stored, query.showRights);
  // Un projet effacé n'est plus dans la base : on ne sait plus s'il était privé, donc on le cache aussi.
  const visible = !entry.projectId || query.showPrivateProjects || inTeam === 1 || isPrivate === 0;
  if (!visible) return { ...entry, projectId: null, projectName: null, detail: { hidden: true } };
  return { ...entry, projectName: entry.projectName ?? (detail?.name as string | undefined) ?? null, detail };
}

export async function listActivity(db: D1Database, query: ActivityQuery): Promise<Activity[]> {
  const { results } = await db
    .prepare(`${SELECT} WHERE a.id < ?2 AND (?3 IS NULL OR a.outcome = ?3) ORDER BY a.id DESC LIMIT ?4`)
    .bind(query.viewerId, query.before ?? Number.MAX_SAFE_INTEGER, query.outcome ?? null, ACTIVITY_PAGE)
    .all<Row>();
  return results.map((row) => toActivity(row, query));
}

/** Dernières actions réussies sur un projet, pour qui a le droit d'en voir les détails. */
export async function listProjectActivity(db: D1Database, viewerId: string, projectId: string): Promise<Activity[]> {
  const { results } = await db
    .prepare(`${SELECT} WHERE a.project_id = ?2 AND a.outcome = 'ok' ORDER BY a.id DESC LIMIT 20`)
    .bind(viewerId, projectId)
    .all<Row>();
  return results.map((row) => toActivity(row, { showRights: false, showPrivateProjects: true }));
}
