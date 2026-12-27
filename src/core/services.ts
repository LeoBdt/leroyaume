import type { RunStatus } from "./hosts/contract";
import {
  BUILD_COMMAND_MAX,
  cleanFolder,
  cleanText,
  cleanWatch,
  isKind,
  type Kind,
  MAX_SERVICES,
  runsAlwaysOn,
  SERVICE_NAME_MAX,
  subdomainProblem,
} from "./project-rules";
import { Refusal } from "./refusal";

/** Un programme mis en ligne depuis le dépôt d'un projet. */
export interface ServiceInput {
  name: string;
  kind: Kind;
  subdomain: string | null;
  /** Vide : la racine du dépôt. */
  folder: string;
  /** Commande de build ou chemin d'un Dockerfile. `null` : détecté automatiquement. */
  buildCommand: string | null;
  /** Dossiers dont un changement redéploie le service. Vide : tout le dépôt. */
  watch: string;
  alwaysOn: boolean;
}

/** Les réglages sont absents si la personne ne voit que la fiche de base du projet. */
export type Service = {
  id: string;
  /** État de son dernier déploiement, ou `null` s'il n'y en a pas eu. */
  status: RunStatus | null;
  /** Son adresse chez l'hébergeur. */
  url: string | null;
} & Pick<ServiceInput, "name" | "kind" | "subdomain"> &
  Partial<Pick<ServiceInput, "folder" | "buildCommand" | "watch" | "alwaysOn">>;

type Column = string | number | null;

const COLUMNS: Record<keyof ServiceInput, string> = {
  name: "name",
  kind: "kind",
  subdomain: "subdomain",
  folder: "folder",
  buildCommand: "build_command",
  watch: "watch",
  alwaysOn: "always_on",
};

export const newId = (): string => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

/** Colonnes et valeurs à écrire, telles que la base les attend. */
export const toServiceColumns = (change: Partial<ServiceInput>): [column: string, value: Column][] =>
  Object.entries(change).map(([key, value]) => [
    COLUMNS[key as keyof ServiceInput],
    typeof value === "boolean" ? Number(value) : value,
  ]);

/** Les services d'un projet `p`, dans l'ordre, sous forme de texte JSON. */
export const SELECT_SERVICES = `(SELECT json_group_array(json_object('id', s.id, 'name', s.name, 'kind', s.kind,
    'subdomain', s.subdomain, 'folder', s.folder, 'buildCommand', s.build_command, 'watch', s.watch, 'alwaysOn', s.always_on,
    'url', s.host_url, 'status', (SELECT d.status FROM deployments d WHERE d.service_id = s.id
      ORDER BY d.created_at DESC, d.rowid DESC LIMIT 1))
    ORDER BY s.position) FROM services s WHERE s.project_id = p.id)`;

export function readServices(stored: string, details: boolean): [Service, ...Service[]] {
  const rows = JSON.parse(stored) as (Omit<ServiceInput, "alwaysOn"> &
    Pick<Service, "id" | "status" | "url"> & { alwaysOn: number })[];
  const [first, ...others] = rows.map(
    ({ id, name, kind, subdomain, folder, buildCommand, watch, alwaysOn, status, url }) => ({
      id,
      name,
      kind,
      subdomain,
      status,
      url,
      ...(details && { folder, buildCommand, watch, alwaysOn: alwaysOn === 1 }),
    }),
  );
  if (!first) throw new Error("project_without_service");
  return [first, ...others];
}

function parseField(key: string, value: unknown): Partial<ServiceInput> {
  if (key === "kind" && isKind(value)) return { kind: value };
  if (key === "alwaysOn" && typeof value === "boolean") return { alwaysOn: value };
  if (key === "subdomain" && value === null) return { subdomain: null };
  if (key === "subdomain" && typeof value === "string") {
    const problem = subdomainProblem(value);
    if (problem) throw new Refusal(problem === "reserved" ? "subdomain_reserved" : "invalid");
    return { subdomain: value };
  }
  if (key === "buildCommand" && value === null) return { buildCommand: null };
  if (key === "name" || key === "buildCommand") {
    const text = cleanText(value, 1, key === "name" ? SERVICE_NAME_MAX : BUILD_COMMAND_MAX);
    if (text !== null) return { [key]: text };
  }
  if (key === "folder") {
    const folder = cleanFolder(value);
    if (folder !== null) return { folder };
  }
  if (key === "watch") {
    const watch = cleanWatch(value);
    if (watch !== null) return { watch };
  }
  throw new Refusal("invalid");
}

/** Vérifie la forme d'un service, ou d'une partie de ses champs. Tout champ inconnu est refusé. */
export function parseServiceChange(input: unknown): Partial<ServiceInput> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Refusal("invalid");
  const fields = Object.entries(input).map(([key, value]) => parseField(key, value));
  if (fields.length === 0) throw new Refusal("invalid");
  return Object.assign({}, ...fields);
}

export function parseServiceInput(input: unknown): ServiceInput {
  const { kind, name, ...rest } = parseServiceChange(input);
  if (kind === undefined || name === undefined) throw new Refusal("invalid");
  return {
    name,
    kind,
    subdomain: null,
    folder: "",
    buildCommand: null,
    watch: "",
    alwaysOn: runsAlwaysOn(kind),
    ...rest,
  };
}

export function parseServices(input: unknown): ServiceInput[] {
  if (!Array.isArray(input) || input.length === 0) throw new Refusal("invalid");
  if (input.length > MAX_SERVICES) throw new Refusal("service_limit");
  return input.map(parseServiceInput);
}

/**
 * Recopie les réglages qu'une version précédente du site a écrits dans la table des projets. Une adresse prise
 * entre-temps n'est pas recopiée : elle reste à qui l'a.
 */
export const catchUpServices = (db: D1Database): D1PreparedStatement[] => [
  db.prepare(
    `INSERT INTO services (id, project_id, position, name, kind, build_command, always_on, subdomain)
     SELECT p.id, p.id, 0, p.kind, p.kind, p.build_command, p.always_on,
       CASE WHEN EXISTS (SELECT 1 FROM services s WHERE s.subdomain = p.subdomain AND s.id <> p.id)
         THEN NULL ELSE p.subdomain END
     FROM projects p WHERE p.services_revision IS NOT p.revision
     ON CONFLICT (id) DO UPDATE SET kind = excluded.kind, build_command = excluded.build_command,
       always_on = excluded.always_on, subdomain = excluded.subdomain`,
  ),
  db.prepare("UPDATE projects SET services_revision = revision WHERE services_revision IS NOT revision"),
];

/** Ajoute un service, seulement si le projet porte la révision que ce lot vient de lui donner. */
export function insertService(
  db: D1Database,
  service: ServiceInput,
  project: { id: string; revision: string },
): D1PreparedStatement {
  const columns: [string, Column][] = [["id", newId()], ["project_id", project.id], ...toServiceColumns(service)];
  return db
    .prepare(
      `INSERT INTO services (${columns.map(([column]) => column).join(", ")}, position)
       SELECT ${columns.map(() => "?").join(", ")},
         (SELECT coalesce(max(position) + 1, 0) FROM services WHERE project_id = ?)
       WHERE EXISTS (SELECT 1 FROM projects WHERE id = ? AND revision = ?)`,
    )
    .bind(...columns.map(([, value]) => value), project.id, project.id, project.revision);
}
