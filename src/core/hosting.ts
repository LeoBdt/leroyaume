import { openHostAccess } from "./host-access";
import type { HostAccess } from "./host-accounts";
import { HOST_MODULES, type HostId, isHostId } from "./hosts";
import { HostBusy, HostGone, type HostModule, HostRefused, type Place, RepositoryDenied } from "./hosts/contract";
import type { Member } from "./members";
import { Refusal } from "./refusal";

/** Le lien entre un projet du Royaume et ce qui tourne pour lui chez un hébergeur. */

export interface Hosting {
  host: HostId;
  /** `null` : le compte commun du Royaume. */
  memberId: string | null;
  /** `null` tant que rien n'est créé chez l'hébergeur. */
  place: Place | null;
}

interface Row {
  host: string;
  member_id: string | null;
  external_id: string | null;
  environment: string | null;
}

export async function readHosting(db: D1Database, projectId: string): Promise<Hosting | null> {
  const row = await db
    .prepare("SELECT host, member_id, external_id, environment FROM hostings WHERE project_id = ?")
    .bind(projectId)
    .first<Row>();
  if (!row || !isHostId(row.host)) return null;
  const { external_id: project, environment } = row;
  return { host: row.host, memberId: row.member_id, place: project && environment ? { project, environment } : null };
}

/** Appelle l'hébergeur avec le compte qui fait tourner le projet. Un refus devient une raison que le site sait dire. */
export async function callHost<T>(
  db: D1Database,
  access: HostAccess,
  { host, memberId }: Pick<Hosting, "host" | "memberId">,
  actorId: string,
  use: (module: HostModule, token: string) => Promise<T>,
): Promise<T> {
  const token = await openHostAccess(db, access, { host, memberId, actorId });
  try {
    return await use(HOST_MODULES[host], token);
  } catch (error) {
    if (error instanceof Refusal) throw error;
    // Seulement l'étape et le statut : ni nom de dépôt, ni accès, ni message de l'hébergeur.
    console.error("host_call_failed", error instanceof Error ? error.message : "unknown");
    if (error instanceof RepositoryDenied) throw new Refusal("host_repository");
    if (error instanceof HostGone) throw new Refusal("host_gone");
    if (error instanceof HostBusy) throw new Refusal("host_busy");
    if (error instanceof HostRefused) throw new Refusal("host_refused");
    throw new Refusal("host_down");
  }
}

/**
 * Où cette personne ouvre un dépôt à l'hébergeur. L'adresse complète désigne le compte : elle n'est donnée qu'à qui le
 * tient. Pour les autres, ou si l'hébergeur ne répond pas, c'est la page de GitHub.
 */
export async function repositoryPage(
  db: D1Database,
  access: HostAccess,
  member: Member,
  host: HostId,
  shared: boolean,
): Promise<string> {
  const { installUrl } = HOST_MODULES[host];
  if (shared && !member.permissions.includes("settings.manage")) return installUrl;
  const account = { host, memberId: shared ? null : member.id };
  try {
    return await callHost(db, access, account, member.id, (module, token) => module.githubUrl(token));
  } catch (error) {
    if (error instanceof Refusal) return installUrl;
    throw error;
  }
}

/**
 * Supprime quelque chose chez l'hébergeur. Déjà parti : c'est ce qu'on voulait. Compte délié : le site n'y peut plus
 * rien, et renvoie `true` pour que la personne sache que c'est resté là-bas. Une panne, elle, arrête tout.
 */
async function leave(remove: Promise<void>): Promise<boolean> {
  try {
    await remove;
    return false;
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    if (error.code === "host_gone") return false;
    if (["host_missing", "host_relink", "host_unavailable"].includes(error.code)) return true;
    throw error;
  }
}

/** Retire le projet de son hébergeur. Renvoie `true` s'il y est resté. */
export async function leaveHost(
  db: D1Database,
  access: HostAccess,
  projectId: string,
  actorId: string,
): Promise<boolean> {
  const hosting = await readHosting(db, projectId);
  const place = hosting?.place;
  if (!place) return false;
  return leave(callHost(db, access, hosting, actorId, (module, token) => module.removePlace(token, place)));
}

/** Retire un seul service de l'hébergeur du projet. Renvoie `true` s'il y est resté. */
export async function leaveService(
  db: D1Database,
  access: HostAccess,
  projectId: string,
  serviceId: string,
  actorId: string,
): Promise<boolean> {
  const hosting = await readHosting(db, projectId);
  const row = await db
    .prepare("SELECT host_id FROM services WHERE id = ? AND project_id = ?")
    .bind(serviceId, projectId)
    .first<{ host_id: string | null }>();
  const known = row?.host_id;
  if (!hosting || !known) return false;
  return leave(callHost(db, access, hosting, actorId, (module, token) => module.removeService(token, known)));
}

/** Oublie ce qui était chez l'hébergeur. Les déploiements restent dans l'historique, arrêtés. */
export const forgetHosting = (db: D1Database, projectId: string): D1PreparedStatement[] => [
  db.prepare("DELETE FROM hostings WHERE project_id = ?").bind(projectId),
  db
    .prepare("UPDATE services SET host_id = NULL, host_source = NULL, host_url = NULL WHERE project_id = ?")
    .bind(projectId),
  db
    .prepare(
      `UPDATE deployments SET status = 'removed',
         finished_at = CASE WHEN status IN ('waiting', 'building', 'deploying') THEN ? ELSE finished_at END
       WHERE project_id = ? AND status <> 'failed'`,
    )
    .bind(Date.now(), projectId),
];
