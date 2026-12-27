import type { Permission, Role } from "../core/permissions";
import type { Kind, ProjectRole } from "../core/project-rules";
import type { Activity, MemberSummary, Project } from "./api";
import { HOSTS } from "./deployment";

export const ROLE_LABELS: Record<Role, { name: string; hint: string }> = {
  utilisateur: { name: "Utilisateur", hint: "Crée et gère ses propres projets." },
  admonce: { name: "Admonce", hint: "Gère aussi les projets des autres." },
  fullonce: { name: "Fullonce", hint: "A tous les droits sur le site." },
};

export const PERMISSION_LABELS: Record<Permission, { name: string; hint: string }> = {
  "projects.create": { name: "Créer des projets", hint: "Dans la limite fixée pour cette personne." },
  "projects.manage_all": { name: "Gérer les projets des autres", hint: "Voir, déployer et régler tous les projets." },
  "hosts.use_shared": {
    name: "Utiliser les comptes communs",
    hint: "Faire tourner ses projets sur les comptes d'hébergeur du Royaume.",
  },
  "projects.delete_all": {
    name: "Supprimer les projets des autres",
    hint: "Mettre à la corbeille, restaurer, effacer.",
  },
  "members.suspend": { name: "Suspendre des Utilisateurs", hint: "Couper et rétablir leur accès au site." },
  "activity.view": { name: "Voir le journal", hint: "Toutes les actions faites sur le site." },
  "rights.manage": { name: "Gérer les rôles et les droits", hint: "Sans pouvoir donner un droit qu'on n'a pas." },
  "settings.manage": { name: "Gérer les paramètres du site", hint: "Hébergeurs, domaine et réglages généraux." },
};

export const KIND_LABELS: Record<Kind, { name: string; plural: string; hint: string }> = {
  site: { name: "Site", plural: "Sites", hint: "Des pages qu'on ouvre dans un navigateur." },
  api: { name: "API", plural: "API", hint: "Un service que d'autres programmes appellent." },
  bot: { name: "Bot", plural: "Bots", hint: "Un programme qui vit sur Discord." },
};

export const PROJECT_ROLE_LABELS: Record<ProjectRole, { name: string; hint: string }> = {
  lecteur: { name: "Lecteur", hint: "Voit tous les détails du projet." },
  contributeur: { name: "Contributeur", hint: "Modifie aussi la fiche." },
  gerant: { name: "Gérant", hint: "Gère aussi l'équipe, l'adresse et les réglages." },
  proprietaire: { name: "Propriétaire", hint: "Peut aussi céder ou supprimer le projet." },
};

export const DOMAIN = "leroyaume.fun";
export const addressOf = (service: { subdomain: string | null }) =>
  service.subdomain ? `${service.subdomain}.${DOMAIN}` : null;
/** Où il répond vraiment : chez son hébergeur s'il y est, sinon l'adresse qui lui est réservée. */
export const reachedAt = (service: { subdomain: string | null; url: string | null }) =>
  service.url ?? addressOf(service);
/** Le service que l'on montre quand il n'y a de la place que pour un : le premier qui a une adresse. */
export const mainService = ({ services }: Pick<Project, "services">) =>
  services.find(({ subdomain }) => subdomain) ?? services[0];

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
  owner_protected: "propriétaire protégé",
  repository_unavailable: "dépôt hors de sa liste GitHub",
  host_repository: "dépôt fermé à l'hébergeur",
  host_missing: "aucun compte relié",
  host_relink: "compte à relier de nouveau",
  host_unavailable: "hébergeur indisponible",
  host_down: "hébergeur en panne",
  host_busy: "hébergeur saturé",
  host_refused: "refusé par l'hébergeur",
  host_gone: "introuvable chez l'hébergeur",
  no_host: "aucun hébergeur choisi",
  no_repository: "aucun dépôt lié",
  deploying: "déploiement déjà en cours",
  github_unavailable: "GitHub en panne",
  ci_failed: "la CI a échoué",
  ci_timeout: "la CI n'a pas fini en deux heures",
  ci_closed: "CI illisible par le site",
};

const FIELDS: Record<string, string> = {
  name: "nom",
  description: "description",
  kind: "type",
  repository: "dépôt",
  subdomain: "adresse",
  private: "visibilité",
  branch: "branche",
  folder: "dossier",
  buildCommand: "build",
  alwaysOn: "fonctionnement en continu",
  autoDeploy: "déploiement à chaque push",
  waitCi: "attente de la CI",
  watch: "dossiers surveillés",
  previews: "aperçus de branches",
  announce: "annonces Discord",
};

function describeProject(action: string, detail: Record<string, unknown>, target: string): string {
  const role = PROJECT_ROLE_LABELS[detail.teamRole as ProjectRole]?.name;
  if (action === "project.create") return "projet créé";
  const fields = (Array.isArray(detail.fields) ? detail.fields : []).map((field) => FIELDS[field] ?? field).join(", ");
  if (action === "project.update") return `fiche modifiée (${fields})`;
  if (action === "project.service.add") return `service ${detail.service} ajouté`;
  if (action === "project.service.update") return `service ${detail.service} modifié (${fields})`;
  if (action === "project.service.remove") return `service ${detail.service} retiré`;
  if (action === "project.icon.set") return "icône changée";
  if (action === "project.icon.remove") return "icône retirée";
  if (action === "project.team.set") return `${target} dans l'équipe comme ${role}`;
  if (action === "project.team.remove") return `${target} hors de l'équipe`;
  if (action === "project.transfer") return `projet cédé à ${target}`;
  if (action === "project.trash") return "projet mis à la corbeille";
  if (action === "project.restore") return "projet restauré";
  if (action === "project.purge") return "projet effacé pour de bon";
  if (action === "project.expire") return "projet effacé après son délai dans la corbeille";
  const host = HOSTS.find(({ id }) => id === detail.host)?.name ?? "l'hébergeur";
  if (action === "project.deploy")
    return detail.push
      ? `déploiement automatique de ${detail.service} (${detail.push})`
      : `déploiement de ${detail.service}`;
  if (action === "project.push") return `push ${detail.commit} non déployé`;
  if (action === "project.stop") return `arrêt de ${detail.service}`;
  if (action === "project.resume") return `relance de ${detail.service}`;
  if (action === "project.variable.set") return `variable ${detail.variable} réglée pour ${detail.service}`;
  if (action === "project.variable.remove") return `variable ${detail.variable} supprimée de ${detail.service}`;
  if (action === "project.host") return `hébergeur choisi : ${host}`;
  if (action === "project.host.leave") return `projet retiré de ${host}`;
  return action;
}

/** Raconte une ligne du journal en français. Le nom du projet est omis quand on est déjà sur sa page. */
export function describeActivity(
  entry: Activity,
  members: MemberSummary[],
  onProjectPage = false,
): { what: string; reason: string | null } {
  const detail = entry.detail ?? {};
  const target = members.find((member) => member.id === detail.member)?.displayName ?? "un membre";
  const reason = typeof detail.reason === "string" ? (REASONS[detail.reason] ?? detail.reason) : null;
  if (entry.action.startsWith("project.")) {
    if (detail.hidden) return { what: "Action sur un projet privé", reason: null };
    const what = describeProject(entry.action, detail, target);
    const alone = onProjectPage || !entry.projectName;
    return { what: alone ? what.charAt(0).toUpperCase() + what.slice(1) : `${entry.projectName} : ${what}`, reason };
  }
  if (entry.action === "github.connect") return { what: `GitHub relié (${detail.repositories} dépôts)`, reason };
  if (entry.action === "github.refresh") return { what: `Dépôts GitHub actualisés (${detail.repositories})`, reason };
  if (entry.action === "host.connect" || entry.action === "host.disconnect") {
    const name = HOSTS.find(({ id }) => id === detail.host)?.name ?? "hébergeur";
    const verb = entry.action === "host.connect" ? "relié" : "délié";
    return { what: detail.shared ? `Compte ${name} du Royaume ${verb}` : `Compte ${name} ${verb}`, reason };
  }
  if (entry.action === "host.lost") {
    const name = HOSTS.find(({ id }) => id === detail.host)?.name ?? "hébergeur";
    return {
      what: detail.shared ? `Accès au compte ${name} du Royaume perdu` : `Accès au compte ${name} perdu`,
      reason,
    };
  }
  if (entry.action === "github.disconnect") return { what: "GitHub retiré", reason };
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
  return { what, reason };
}
