/** Droits sur le site. Le rôle donne les droits de départ, puis chacun peut être ajouté ou retiré à la main. */

export const ROLES = ["utilisateur", "admonce", "fullonce"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "projects.create",
  "projects.manage_all",
  "projects.delete_all",
  "hosts.use_shared",
  "members.suspend",
  "activity.view",
  "rights.manage",
  "settings.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Écarts par rapport au rôle : `true` ajoute le droit, `false` le retire. */
export type Overrides = Partial<Record<Permission, boolean>>;

const ADMONCE: readonly Permission[] = [
  "projects.create",
  "projects.manage_all",
  "hosts.use_shared",
  "members.suspend",
  "activity.view",
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  utilisateur: ["projects.create"],
  admonce: ADMONCE,
  fullonce: PERMISSIONS,
};

export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);
export const isPermission = (value: unknown): value is Permission => PERMISSIONS.includes(value as Permission);

/** Droits réels d'une personne. Un fondateur les a toujours tous, quoi que dise la base. */
export function effectivePermissions(role: Role, overrides: Overrides, founder: boolean): Permission[] {
  if (founder) return [...PERMISSIONS];
  return PERMISSIONS.filter((permission) => overrides[permission] ?? ROLE_PERMISSIONS[role].includes(permission));
}

export const includesAll = (owned: readonly Permission[], wanted: readonly Permission[]): boolean =>
  wanted.every((permission) => owned.includes(permission));
