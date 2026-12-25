import type { Permission, Role } from "../core/permissions";
import type { Activity, MemberSummary } from "./api";

export const ROLE_LABELS: Record<Role, { name: string; hint: string }> = {
  utilisateur: { name: "Utilisateur", hint: "Crée et gère ses propres projets." },
  admonce: { name: "Admonce", hint: "Gère aussi les projets des autres." },
  fullonce: { name: "Fullonce", hint: "A tous les droits sur le site." },
};

export const PERMISSION_LABELS: Record<Permission, { name: string; hint: string }> = {
  "projects.create": { name: "Créer des projets", hint: "Dans la limite fixée pour cette personne." },
  "projects.manage_all": { name: "Gérer les projets des autres", hint: "Voir, déployer et régler tous les projets." },
  "projects.delete_all": { name: "Supprimer les projets des autres", hint: "Action définitive." },
  "members.suspend": { name: "Suspendre des Utilisateurs", hint: "Couper et rétablir leur accès au site." },
  "activity.view": { name: "Voir le journal", hint: "Toutes les actions faites sur le site." },
  "rights.manage": { name: "Gérer les rôles et les droits", hint: "Sans pouvoir donner un droit qu'on n'a pas." },
  "settings.manage": { name: "Gérer les paramètres du site", hint: "Hébergeurs, domaine et réglages généraux." },
};

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const RELATIVE = new Intl.RelativeTimeFormat("fr-FR", { numeric: "auto", style: "short" });

export const formatDate = (time: number) => DATE.format(time);

export function formatAgo(time: number): string {
  const minutes = Math.round((time - Date.now()) / 60_000);
  if (minutes > -1) return "à l'instant";
  if (minutes > -60) return RELATIVE.format(minutes, "minute");
  if (minutes > -60 * 24) return RELATIVE.format(Math.round(minutes / 60), "hour");
  if (minutes > -60 * 24 * 30) return RELATIVE.format(Math.round(minutes / 1440), "day");
  return formatDate(time);
}

const REASONS: Record<string, string> = {
  forbidden: "droit manquant",
  founder_protected: "fondateur protégé",
  own_rights: "ses propres droits",
  outranked: "personne plus gradée",
  cannot_grant: "droit non possédé",
};

/** Raconte une ligne du journal en français. */
export function describeActivity(entry: Activity, members: MemberSummary[]): { what: string; reason: string | null } {
  const detail = entry.detail ?? {};
  const target = members.find((member) => member.id === detail.member)?.displayName ?? "un membre";
  const parts: string[] = [];
  if (typeof detail.role === "string") {
    parts.push(`rôle ${ROLE_LABELS[detail.role as Role]?.name ?? detail.role}`);
  }
  if (typeof detail.projectLimit === "number") parts.push(`limite de ${detail.projectLimit} projets`);
  if (typeof detail.suspended === "boolean") parts.push(detail.suspended ? "accès suspendu" : "accès rétabli");
  for (const [permission, granted] of Object.entries((detail.permissions as Record<string, unknown>) ?? {})) {
    const name = PERMISSION_LABELS[permission as Permission]?.name ?? permission;
    parts.push(`«\u00a0${name}\u00a0» ${granted === true ? "ajouté" : granted === false ? "retiré" : "remis au rôle"}`);
  }
  if (detail.hidden) parts.push("droits modifiés");
  const what = entry.action === "member.update" ? `${target} : ${parts.join(", ")}` : entry.action;
  return { what, reason: typeof detail.reason === "string" ? (REASONS[detail.reason] ?? detail.reason) : null };
}
