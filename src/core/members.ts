import { auditStatement } from "./audit";
import { avatarVersion } from "./avatars";
import {
  effectivePermissions,
  includesAll,
  isPermission,
  isRole,
  type Overrides,
  PERMISSIONS,
  type Permission,
  ROLE_PERMISSIONS,
  type Role,
} from "./permissions";
import { Refusal } from "./refusal";

export interface Member {
  id: string;
  username: string;
  displayName: string;
  /** Version de sa photo, ou `null` s'il n'en a pas. */
  avatar: string | null;
  role: Role;
  founder: boolean;
  overrides: Overrides;
  permissions: Permission[];
  projectLimit: number;
  suspended: boolean;
  suspendedBy: string | null;
  revision: string;
  createdAt: number;
  lastLoginAt: number;
}

/** Identité confirmée par Discord. */
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  /** Où lire sa photo chez Discord. */
  avatar: string | null;
}

/** Changement demandé. `null` sur un droit le remet à la valeur donnée par le rôle. */
export interface MemberChange {
  role?: Role;
  projectLimit?: number;
  suspended?: boolean;
  permissions?: Partial<Record<Permission, boolean | null>>;
}

export interface MemberRow {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  project_limit: number;
  suspended_at: number | null;
  suspended_by: string | null;
  revision: string;
  created_at: number;
  last_login_at: number;
  overrides: string | null;
  avatar: string | null;
}

export const SELECT_MEMBER = `SELECT m.*, (SELECT json_group_object(p.permission, p.granted) FROM member_permissions p
  WHERE p.member_id = m.id) AS overrides FROM members m`;

export function toMember(row: MemberRow, founders: readonly string[]): Member {
  const stored = JSON.parse(row.overrides ?? "{}") as Record<string, number>;
  const overrides: Overrides = {};
  for (const [permission, granted] of Object.entries(stored)) {
    if (isPermission(permission)) overrides[permission] = granted === 1;
  }
  const founder = founders.includes(row.id);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatar: avatarVersion(row.avatar),
    role: founder ? "fullonce" : row.role,
    founder,
    overrides: founder ? {} : overrides,
    permissions: effectivePermissions(row.role, overrides, founder),
    projectLimit: row.project_limit,
    suspended: !founder && row.suspended_at !== null,
    suspendedBy: row.suspended_by,
    revision: row.revision,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function findMember(db: D1Database, founders: readonly string[], id: string): Promise<Member | null> {
  const row = await db.prepare(`${SELECT_MEMBER} WHERE m.id = ?`).bind(id).first<MemberRow>();
  return row ? toMember(row, founders) : null;
}

export async function listMembers(db: D1Database, founders: readonly string[]): Promise<Member[]> {
  const { results } = await db.prepare(`${SELECT_MEMBER} ORDER BY m.display_name COLLATE NOCASE`).all<MemberRow>();
  return results.map((row) => toMember(row, founders));
}

/** Enregistre une connexion. Une nouvelle personne arrive toujours comme Utilisateur. */
export async function recordLogin(db: D1Database, founders: readonly string[], profile: Profile): Promise<Member> {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO members (id, username, display_name, created_at, last_login_at, revision, avatar)
       VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6)
       ON CONFLICT (id) DO UPDATE SET username = ?2, display_name = ?3, last_login_at = ?4, avatar = ?6`,
    )
    .bind(profile.id, profile.username, profile.displayName, now, crypto.randomUUID(), profile.avatar)
    .run();
  const member = await findMember(db, founders, profile.id);
  if (!member) throw new Error("membre introuvable après enregistrement");
  return member;
}

/** Vérifie la forme d'un changement reçu de l'extérieur. Tout champ inconnu est refusé. */
export function parseMemberChange(input: unknown): MemberChange {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Refusal("invalid");
  const change: MemberChange = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "role" && isRole(value)) change.role = value;
    else if (key === "suspended" && typeof value === "boolean") change.suspended = value;
    else if (key === "projectLimit" && Number.isInteger(value) && value >= 0 && value <= 100) {
      change.projectLimit = value;
    } else if (key === "permissions" && typeof value === "object" && value !== null && !Array.isArray(value)) {
      const permissions: NonNullable<MemberChange["permissions"]> = {};
      for (const [permission, granted] of Object.entries(value)) {
        if (!isPermission(permission) || !(granted === null || typeof granted === "boolean")) {
          throw new Refusal("invalid");
        }
        permissions[permission] = granted;
      }
      change.permissions = permissions;
    } else throw new Refusal("invalid");
  }
  if (Object.keys(change).length === 0) throw new Refusal("invalid");
  return change;
}

/** Écarts après le changement. Changer de rôle repart des droits de ce rôle. */
function nextOverrides(target: Member, role: Role, change: MemberChange): Overrides {
  const next: Overrides = role === target.role ? { ...target.overrides } : {};
  const inherited = effectivePermissions(role, {}, false);
  for (const [permission, granted] of Object.entries(change.permissions ?? {}) as [Permission, boolean | null][]) {
    if (granted === null || granted === inherited.includes(permission)) delete next[permission];
    else next[permission] = granted;
  }
  return next;
}

function checkChange(actor: Member, target: Member, change: MemberChange, permissions: Permission[]): void {
  const touchesRights =
    change.role !== undefined || change.permissions !== undefined || change.projectLimit !== undefined;
  const managesRights = actor.permissions.includes("rights.manage");

  if (touchesRights && !managesRights) throw new Refusal("forbidden");
  if (change.suspended !== undefined) {
    if (!actor.permissions.includes("members.suspend")) throw new Refusal("forbidden");
    if (target.role !== "utilisateur" && !managesRights) throw new Refusal("outranked");
    // Lever une suspension : celui qui l'a posée, ou quelqu'un qui gère les droits.
    if (target.suspended && !change.suspended && target.suspendedBy !== actor.id && !managesRights) {
      throw new Refusal("outranked");
    }
  }
  if (target.founder) throw new Refusal("founder_protected");
  if (target.id === actor.id) throw new Refusal("own_rights");
  // On n'agit ni sur quelqu'un qui a un droit qu'on n'a pas, ni pour donner un droit qu'on n'a pas.
  if (!includesAll(actor.permissions, target.permissions)) throw new Refusal("outranked");
  if (!includesAll(actor.permissions, permissions)) throw new Refusal("cannot_grant");
  // Le nom du rôle compte aussi : un « Fullonce » vidé de ses droits resterait intouchable pour un Admonce.
  if (change.role && !includesAll(actor.permissions, ROLE_PERMISSIONS[change.role])) throw new Refusal("cannot_grant");
  // Seul quelqu'un qui a tous les droits désigne une personne de plus pour les gérer.
  const gainsManagement = permissions.includes("rights.manage") && !target.permissions.includes("rights.manage");
  if (gainsManagement && !includesAll(actor.permissions, PERMISSIONS)) throw new Refusal("cannot_grant");
}

export async function updateMember(
  db: D1Database,
  founders: readonly string[],
  actor: Member,
  targetId: string,
  change: MemberChange,
): Promise<Member> {
  const target = await findMember(db, founders, targetId);
  if (!target) throw new Refusal("not_found");
  const role = change.role ?? target.role;
  const overrides = nextOverrides(target, role, change);
  const entry = { actorId: actor.id, action: "member.update", detail: { member: targetId, ...change } };

  try {
    checkChange(actor, target, change, effectivePermissions(role, overrides, false));
  } catch (error) {
    if (error instanceof Refusal) {
      const detail = { ...entry.detail, reason: error.code };
      await auditStatement(db, { ...entry, detail, outcome: "refused" }).run();
    }
    throw error;
  }

  // Rien ne s'écrit si la personne visée ou celle qui agit a changé depuis la lecture. Chaque requête du
  // lot vérifie la nouvelle révision : si la première n'a rien modifié, les suivantes ne font rien.
  const revision = crypto.randomUUID();
  const applied = "EXISTS (SELECT 1 FROM members WHERE id = ? AND revision = ?)";
  const suspendedAt = change.suspended ? Date.now() : null;
  const statements = [
    db
      .prepare(
        `UPDATE members SET role = ?1, project_limit = ?2, revision = ?3,
         suspended_at = CASE WHEN ?5 THEN ?6 ELSE suspended_at END,
         suspended_by = CASE WHEN ?5 THEN ?7 ELSE suspended_by END
         WHERE id = ?4 AND revision = ?8 AND EXISTS (SELECT 1 FROM members WHERE id = ?9 AND revision = ?10)`,
      )
      .bind(
        role,
        change.projectLimit ?? target.projectLimit,
        revision,
        targetId,
        change.suspended === undefined ? 0 : 1,
        suspendedAt,
        change.suspended ? actor.id : null,
        target.revision,
        actor.id,
        actor.revision,
      ),
  ];
  if (change.role !== undefined || change.permissions !== undefined) {
    statements.push(
      db
        .prepare(`DELETE FROM member_permissions WHERE member_id = ? AND ${applied}`)
        .bind(targetId, targetId, revision),
    );
    for (const [permission, granted] of Object.entries(overrides)) {
      statements.push(
        db
          .prepare(`INSERT INTO member_permissions (member_id, permission, granted) SELECT ?, ?, ? WHERE ${applied}`)
          .bind(targetId, permission, granted ? 1 : 0, targetId, revision),
      );
    }
  }
  if (change.suspended) {
    statements.push(
      db.prepare(`DELETE FROM sessions WHERE member_id = ? AND ${applied}`).bind(targetId, targetId, revision),
    );
  }
  const [written] = await db.batch(
    statements.concat(auditStatement(db, { ...entry, outcome: "ok" }, { table: "members", id: targetId, revision })),
  );
  if (written?.meta.changes !== 1) throw new Refusal("conflict");

  const updated = await findMember(db, founders, targetId);
  if (!updated) throw new Refusal("not_found");
  return updated;
}
