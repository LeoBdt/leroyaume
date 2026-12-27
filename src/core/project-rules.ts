import type { Permission } from "./permissions";

/** Règles des projets, sans base de données : le site les applique aussi pour guider la saisie. */

export const KINDS = ["site", "api", "bot"] as const;
export type Kind = (typeof KINDS)[number];

/** Rôles que l'on donne dans un projet. Le propriétaire est à part : il n'y en a qu'un. */
export const TEAM_ROLES = ["lecteur", "contributeur", "gerant"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export type ProjectRole = TeamRole | "proprietaire";

export const isKind = (value: unknown): value is Kind => KINDS.includes(value as Kind);
export const isTeamRole = (value: unknown): value is TeamRole => TEAM_ROLES.includes(value as TeamRole);

export const TRASH_DAYS = 7;
export const NAME_MAX = 40;
export const DESCRIPTION_MAX = 200;
export const BUILD_COMMAND_MAX = 200;
export const SERVICE_NAME_MAX = 30;
export const MAX_SERVICES = 10;
/** Côté d'une icône de projet, en pixels. */
export const ICON_SIZE = 192;

/** Un site démarre quand on l'ouvre. Une API ou un bot reste allumé. */
export const runsAlwaysOn = (kind: Kind): boolean => kind !== "site";

/** Ce qu'une personne peut faire sur un projet. */
export interface Access {
  /** Voir la fiche de base. */
  view: boolean;
  /** Voir le dépôt, l'équipe et l'activité. */
  details: boolean;
  /** Modifier le nom, la description, le type et le dépôt. */
  edit: boolean;
  /** Gérer l'équipe, l'adresse et les réglages de déploiement. */
  manage: boolean;
  /** Rendre privé ou public, céder le projet. */
  own: boolean;
  /** Mettre à la corbeille, restaurer, effacer. */
  remove: boolean;
}

export function accessOf(
  role: ProjectRole | null,
  permissions: readonly Permission[],
  project: { private: boolean; deleted: boolean },
): Access {
  const managesAll = permissions.includes("projects.manage_all");
  const removesAll = permissions.includes("projects.delete_all");
  const owner = role === "proprietaire";
  const remove = owner || removesAll;
  // Dans la corbeille, un projet ne se voit et ne se touche que pour le restaurer ou l'effacer.
  if (project.deleted) {
    return { view: remove, details: remove, edit: false, manage: false, own: false, remove };
  }
  const manage = owner || role === "gerant" || managesAll;
  const details = role !== null || managesAll || removesAll;
  return {
    view: details || !project.private,
    details,
    edit: manage || role === "contributeur",
    manage,
    own: owner || (managesAll && removesAll),
    remove,
  };
}

// Caractères invisibles ou qui inversent le sens de lecture : ils servent à imiter un autre nom.
const DECEPTIVE = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u;

/** Texte nettoyé, ou `null` s'il n'est pas acceptable. */
export function cleanText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string" || DECEPTIVE.test(value)) return null;
  const text = value.trim();
  return text.length >= min && text.length <= max ? text : null;
}

/** Accepte l'adresse d'un dépôt GitHub ou « compte/dépôt », et renvoie toujours cette forme courte. */
export function cleanRepository(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const short = value
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  const [, name] = short.match(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/([A-Za-z0-9._-]{1,100})$/) ?? [];
  return name && !/^\.+$/.test(name) ? short : null;
}

/** Nom de branche accepté par git, sans les formes qui se liraient comme une option ou un chemin relatif. */
export function cleanBranch(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const branch = value.trim();
  const valid = /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,99}$/.test(branch) && !/\.\.|\/\/|\/\.|[/.]$|\.lock(\/|$)/.test(branch);
  return valid ? branch : null;
}

/** Dossier d'un dépôt, sans chemin qui en sorte. Vide pour la racine. */
export function cleanFolder(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 100) return null;
  const folder = value.trim().replace(/^\.\/|\/$/g, "");
  if (folder === "" || folder === ".") return "";
  const valid = folder.split("/").every((part) => /^[\w.@-]+$/.test(part) && !/^\.+$|^-/.test(part));
  return valid ? folder : null;
}

export const WATCH_MAX = 10;

/** Dossiers ou fichiers surveillés, séparés par une virgule. Vide : tout le dépôt. `null` : l'un d'eux est mal formé. */
export function cleanWatch(value: unknown): string | null {
  if (typeof value !== "string" || value.length > WATCH_MAX * 101) return null;
  const paths = value
    .split(",")
    .map((path) => path.trim().replace(/^\/|\/\*{1,2}$/g, ""))
    .filter(Boolean)
    .map(cleanFolder);
  if (paths.some((path) => !path) || paths.length > WATCH_MAX) return null;
  return [...new Set(paths)].join(", ");
}

/** Un de ces fichiers est-il dans ce que le service surveille ? */
export const changesService = (watch: string, files: readonly string[]): boolean =>
  watch === "" || watch.split(", ").some((path) => files.some((file) => file === path || file.startsWith(`${path}/`)));

/** Adresses gardées pour le site, le courrier, et tout nom qui pourrait servir à tromper un membre. */
const RESERVED = new Set(
  `www admin administration root api api-interne mcp mail smtp imap pop pop3 webmail mx ftp ns ns1 ns2 dns
   autoconfig autodiscover preprod prod production staging dev test localhost status statut cdn assets static
   auth oauth login connexion compte account accounts password securite security support aide help paiement
   billing discord github railway vercel cloudflare royaume le-royaume leroyaume`.split(/\s+/),
);

export type SubdomainProblem = "invalid" | "reserved";

export function subdomainProblem(value: string): SubdomainProblem | null {
  // Pas de double tiret : « xn-- » cache des caractères d'un autre alphabet.
  if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(value) || value.includes("--")) return "invalid";
  return RESERVED.has(value) ? "reserved" : null;
}
