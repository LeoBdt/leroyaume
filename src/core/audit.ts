/** Journal d'audit. On n'y écrit jamais de secret ni de valeur de variable d'environnement. */

export interface AuditEntry {
  actorId: string;
  action: string;
  outcome: "ok" | "refused" | "failed";
  detail?: Record<string, unknown>;
}

export interface Activity {
  id: number;
  at: string;
  actorId: string;
  actorName: string | null;
  viaAgent: string | null;
  action: string;
  outcome: AuditEntry["outcome"];
  detail: Record<string, unknown> | null;
}

/**
 * Requête qui écrit une ligne. Avec une révision, la ligne ne s'écrit que si le changement qu'elle raconte
 * a bien eu lieu dans le même lot.
 */
export function auditStatement(
  db: D1Database,
  entry: AuditEntry,
  memberId?: string,
  revision?: string,
): D1PreparedStatement {
  const values = [entry.actorId, entry.action, entry.outcome, entry.detail ? JSON.stringify(entry.detail) : null];
  const insert = "INSERT INTO audit_log (actor_id, action, outcome, detail)";
  if (memberId === undefined || revision === undefined)
    return db.prepare(`${insert} VALUES (?, ?, ?, ?)`).bind(...values);
  return db
    .prepare(`${insert} SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM members WHERE id = ? AND revision = ?)`)
    .bind(...values, memberId, revision);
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
  showRights: boolean;
  /** Ne renvoie que les lignes plus anciennes que celle-ci. */
  before?: number | undefined;
  outcome?: AuditEntry["outcome"] | undefined;
}

export const ACTIVITY_PAGE = 50;

export async function listActivity(db: D1Database, query: ActivityQuery): Promise<Activity[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.at, a.actor_id AS actorId, m.display_name AS actorName, a.via_agent AS viaAgent,
              a.action, a.outcome, a.detail
       FROM audit_log a LEFT JOIN members m ON m.id = a.actor_id
       WHERE a.id < ?1 AND (?2 IS NULL OR a.outcome = ?2)
       ORDER BY a.id DESC LIMIT ?3`,
    )
    .bind(query.before ?? Number.MAX_SAFE_INTEGER, query.outcome ?? null, ACTIVITY_PAGE)
    .all<Omit<Activity, "detail"> & { detail: string | null }>();
  return results.map((row) => ({ ...row, detail: readDetail(row.detail, query.showRights) }));
}
