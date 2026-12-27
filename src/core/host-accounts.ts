import { auditStatement } from "./audit";
import { HOST_IDS, HOST_MODULES, type HostId } from "./hosts";
import type { Departure, HostApp } from "./hosts/contract";
import type { Member } from "./members";
import { Refusal } from "./refusal";
import { seal } from "./seal";

/**
 * Comptes d'hébergeur. Chacun relie le sien, et le Royaume en a un en commun, réservé à qui en a le droit. L'accès
 * reçu est chiffré avant d'être gardé, et n'est jamais renvoyé à personne.
 */

/** De quoi parler aux hébergeurs. Un hébergeur sans application n'est pas encore utilisable. */
export interface HostAccess {
  apps: Partial<Record<HostId, HostApp>>;
  /** Clé de chiffrement des accès : 32 octets en base64. */
  key: string;
}

export interface LinkedAccount {
  label: string;
  linkedAt: number;
  /** L'hébergeur a refusé l'accès : le compte est à relier de nouveau. */
  lost: boolean;
}

export interface Host {
  id: HostId;
  name: string;
  ready: boolean;
  /** Où ouvrir un dépôt à l'application GitHub de l'hébergeur. */
  installUrl: string;
  mine: LinkedAccount | null;
  /** Absent si la personne n'a pas droit au compte commun. */
  shared?: LinkedAccount | null;
}

/** Où l'accès est rangé : il ne s'ouvre que pour ce compte. */
export const sealPlace = (host: HostId, memberId: string | null) => `host_accounts:${host}:${memberId ?? "royaume"}`;

function requireShared(member: Member): void {
  if (!member.permissions.includes("settings.manage")) throw new Refusal("forbidden");
}

function appOf(access: HostAccess, host: HostId): HostApp {
  const app = access.apps[host];
  if (!app) throw new Refusal("host_unavailable");
  return app;
}

export async function listHosts(db: D1Database, access: HostAccess, member: Member): Promise<Host[]> {
  const { results } = await db
    .prepare(
      "SELECT host, member_id, label, linked_at, lost_at FROM host_accounts WHERE member_id = ? OR member_id IS NULL",
    )
    .bind(member.id)
    .all<{ host: string; member_id: string | null; label: string; linked_at: number; lost_at: number | null }>();
  const find = (host: HostId, memberId: string | null): LinkedAccount | null => {
    const row = results.find((candidate) => candidate.host === host && candidate.member_id === memberId);
    return row ? { label: row.label, linkedAt: row.linked_at, lost: row.lost_at !== null } : null;
  };
  const allowed = (["hosts.use_shared", "settings.manage"] as const).some((name) => member.permissions.includes(name));
  return HOST_IDS.map((id) => ({
    id,
    name: HOST_MODULES[id].name,
    installUrl: HOST_MODULES[id].installUrl,
    ready: access.apps[id] !== undefined,
    mine: find(id, member.id),
    ...(allowed && { shared: find(id, null) }),
  }));
}

/** Le compte d'un hébergeur qui peut encore servir : celui d'une personne, ou le compte commun (`member_id` vide). */
export const USABLE_ACCOUNT = "SELECT 1 FROM host_accounts WHERE host = ? AND member_id IS ? AND lost_at IS NULL";

/** Pourquoi cette personne ne peut pas faire tourner un projet sur ce compte, ou `null` si elle le peut. */
export async function hostRefusal(
  db: D1Database,
  member: Member,
  choice: { id: HostId; shared: boolean },
): Promise<"forbidden" | "host_missing" | "host_relink" | null> {
  if (choice.shared && !member.permissions.includes("hosts.use_shared")) return "forbidden";
  const row = await db
    .prepare("SELECT lost_at FROM host_accounts WHERE host = ? AND member_id IS ?")
    .bind(choice.id, choice.shared ? null : member.id)
    .first<{ lost_at: number | null }>();
  return !row ? "host_missing" : row.lost_at !== null ? "host_relink" : null;
}

/** Adresse où la personne donne son accord. `shared` : pour le compte commun. */
export async function hostAuthorizeUrl(
  access: HostAccess,
  member: Member,
  host: HostId,
  shared: boolean,
  departure: Departure,
): Promise<string> {
  if (shared) requireShared(member);
  return HOST_MODULES[host].authorizeUrl(appOf(access, host), departure);
}

/** Relie le compte, ou remplace celui qui l'était. */
export async function linkHost(
  db: D1Database,
  access: HostAccess,
  member: Member,
  host: HostId,
  shared: boolean,
  departure: Omit<Departure, "state">,
  code: string,
): Promise<void> {
  // Le droit a pu être retiré pendant le passage chez l'hébergeur.
  if (shared) requireShared(member);
  const account = await HOST_MODULES[host].openAccount(appOf(access, host), departure, code);
  const memberId = shared ? null : member.id;
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  await db.batch([
    db
      .prepare(
        `INSERT INTO host_accounts (id, host, member_id, external_id, label, token, linked_by, linked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (${shared ? "host) WHERE member_id IS NULL" : "host, member_id) WHERE member_id IS NOT NULL"}
         DO UPDATE SET external_id = excluded.external_id, label = excluded.label, token = excluded.token,
           linked_by = excluded.linked_by, linked_at = excluded.linked_at,
           access = NULL, access_until = 0, renewing_until = 0, lost_at = NULL`,
      )
      .bind(
        id,
        host,
        memberId,
        account.externalId,
        account.label,
        await seal(access.key, sealPlace(host, memberId), account.token),
        member.id,
        Date.now(),
      ),
    auditStatement(db, { actorId: member.id, action: "host.connect", outcome: "ok", detail: { host, shared } }),
  ]);
}

/** Oublie l'accès. Ce qui tourne chez l'hébergeur continue de tourner. */
export async function unlinkHost(db: D1Database, member: Member, host: HostId, shared: boolean): Promise<void> {
  if (shared) requireShared(member);
  await db.batch([
    db.prepare("DELETE FROM host_accounts WHERE host = ? AND member_id IS ?").bind(host, shared ? null : member.id),
    auditStatement(db, { actorId: member.id, action: "host.disconnect", outcome: "ok", detail: { host, shared } }),
  ]);
}
