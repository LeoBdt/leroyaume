import type { Activity } from "../core/audit";
import type { Deployment, Push } from "../core/deployments";
import type { GithubAccount, Repository } from "../core/github";
import type { Inspection as Detection } from "../core/github-app";
import type { Host } from "../core/host-accounts";
import type { LogLine, LogSource } from "../core/hosts/contract";
import type { Member, MemberChange } from "../core/members";
import type { TeamRole } from "../core/project-rules";
import type { HostChoice, NewProject, Project, ProjectDetails, ProjectInput, TeamMember } from "../core/projects";
import type { RefusalCode } from "../core/refusal";
import type { Service, ServiceInput } from "../core/services";
import type { Variables } from "../core/variables";
import { noteVersion } from "./freshness";

export type {
  Activity,
  Deployment,
  Detection,
  Host,
  Member,
  MemberChange,
  Project,
  ProjectDetails,
  ProjectInput,
  Push,
  Repository,
  Service,
  ServiceInput,
  TeamMember,
};

export type NewProjectInput = Partial<ProjectInput> & Pick<NewProject, "services"> & Partial<Pick<NewProject, "host">>;

/** Ce que l'on voit d'un autre membre quand on ne gère pas les droits. */
export type MemberSummary = Omit<Member, "overrides" | "permissions" | "projectLimit" | "suspendedBy" | "revision"> &
  Partial<Member>;

export interface Me {
  member: Member;
  csrfToken: string;
}

const MESSAGES: Partial<Record<RefusalCode | string, string>> = {
  forbidden: "Tu n'as pas le droit de faire ça.",
  founder_protected: "Les droits d'un fondateur ne se modifient pas.",
  own_rights: "Tu ne peux pas modifier tes propres droits.",
  outranked: "Cette personne a des droits que tu n'as pas : tu ne peux pas agir sur son compte.",
  cannot_grant: "Tu ne peux pas donner un droit que tu n'as pas.",
  owner_protected: "Le rôle du propriétaire ne se modifie pas : il faut lui demander de céder le projet.",
  limit_reached: "La limite de projets est atteinte. Un projet dans la corbeille compte encore.",
  subdomain_taken: "Cette adresse est déjà prise.",
  subdomain_reserved: "Cette adresse est réservée par le Royaume.",
  service_name_taken: "Un autre service de ce projet porte déjà ce nom.",
  service_limit: "Un projet a dix services au maximum.",
  last_service: "Un projet garde au moins un service. Pour tout retirer, supprime le projet.",
  repository_unavailable: "Tu ne peux lier qu'un dépôt de ta liste GitHub. Actualise-la, puis recommence.",
  github_unavailable: "GitHub ne répond pas comme prévu. Réessaie dans un instant.",
  host_unavailable: "Cet hébergeur ne peut pas encore être relié.",
  host_missing: "Aucun compte n'est relié chez cet hébergeur.",
  host_relink: "L'hébergeur ne reconnaît plus l'accès du site. Relie le compte de nouveau.",
  host_down: "L'hébergeur ne répond pas comme prévu. Réessaie dans un instant.",
  host_repository: "L'hébergeur n'a pas accès à ce dépôt.",
  host_busy: "L'hébergeur demande d'attendre. Réessaie dans quelques minutes.",
  host_refused: "L'hébergeur a refusé. La limite de ton offre est peut-être atteinte.",
  host_gone: "Le projet n'est plus chez l'hébergeur, ou son compte n'y a plus accès. Déploie pour le recréer.",
  not_running: "Ce service ne tourne pas.",
  host_running: "Le projet tourne encore chez son hébergeur. Retire-le d'abord, dans Réglages.",
  no_host: "Choisis d'abord un hébergeur, dans Réglages.",
  no_repository: "Lie d'abord un dépôt, dans Réglages.",
  deploying: "Un déploiement est déjà en cours.",
  invalid: "Une des valeurs n'est pas acceptée. Vérifie ta saisie.",
  conflict: "Cette fiche vient d'être modifiée par quelqu'un d'autre. Recharge la page, puis recommence.",
  too_many: "Trop de modifications d'affilée. Attends une minute.",
  not_found: "Introuvable. La fiche a peut-être été supprimée.",
  csrf_refused: "Ta session a changé. Recharge la page.",
};

export const messageOf = (code: string) =>
  MESSAGES[code] ?? "Le site ne répond pas comme prévu. Réessaie dans un instant.";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(messageOf(code));
  }
}

let csrfToken = "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "network");
  }
  noteVersion(response);
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, body.error ?? "");
  return body;
}

const send = <T>(method: string, path: string, body?: unknown) =>
  request<T>(path, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export async function fetchMe(): Promise<Me | null> {
  try {
    const me = await request<Me>("/api/me");
    csrfToken = me.csrfToken;
    return me;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export const fetchMembers = () => request<{ members: MemberSummary[] }>("/api/members").then((body) => body.members);
export function fetchActivity(filter: { outcome?: string; before?: number }) {
  const query = new URLSearchParams();
  if (filter.outcome) query.set("outcome", filter.outcome);
  if (filter.before) query.set("before", String(filter.before));
  return request<{ activity: Activity[] }>(`/api/activity?${query}`).then((body) => body.activity);
}
export const logout = () => send("POST", "/api/auth/logout");
export const updateMember = (id: string, change: MemberChange) =>
  send<{ member: MemberSummary }>("PATCH", `/api/members/${id}`, change).then((body) => body.member);

/** Adresses des lectures gardées en mémoire. */
export const KEYS = {
  github: "github",
  hosts: "hosts",
  activity: (outcome: string) => `activity:${outcome}`,
  project: (id: string) => `project:${id}`,
};

export interface Github {
  account: GithubAccount | null;
  repositories: Repository[];
  installUrl: string;
}
export const fetchGithub = () => request<Github>("/api/github");
export const inspectRepository = (id: number) =>
  request<{ detection: Detection }>(`/api/github/repositories/${id}`).then((body) => body.detection);
export const repositoryIconUrl = (id: number, path: string) =>
  `/api/github/repositories/${id}/icon?path=${encodeURIComponent(path)}`;
export const fetchHosts = () => request<{ hosts: Host[] }>("/api/hosts").then((body) => body.hosts);
/** Quitte le site pour l'hébergeur, qui ramène à la page en cours. `shared` : pour le compte commun. */
export const connectHost = (host: Host["id"], shared: boolean) =>
  send<{ url: string }>("POST", `/api/hosts/${host}`, { from: location.pathname, shared }).then(({ url }) =>
    location.assign(url),
  );
/** S'ouvre dans un onglet : le site renvoie vers GitHub, où la personne ouvre un dépôt à l'hébergeur. */
export const repositoryPage = (host: Host["id"], shared: boolean) => `/api/hosts/${host}/github?shared=${shared}`;
export const disconnectHost = (host: Host["id"], shared: boolean) => send("DELETE", `/api/hosts/${host}`, { shared });
/** Relit la liste sans quitter le site. */
export const refreshGithub = () => send("POST", "/api/github/refresh");
export const disconnectGithub = () => send("DELETE", "/api/github");
/** Quitte le site pour GitHub, qui ramène à la page en cours. */
export const connectGithub = () =>
  send<{ url: string }>("POST", "/api/github/connect", { from: location.pathname }).then(({ url }) =>
    location.assign(url),
  );

export const fetchProjects = () => request<{ projects: Project[] }>("/api/projects").then((body) => body.projects);
export const fetchProject = (id: string) => request<ProjectDetails>(`/api/projects/${id}`);
export const createProject = (input: NewProjectInput) =>
  send<{ project: Project }>("POST", "/api/projects", input).then((body) => body.project);
export const updateProject = (id: string, change: Partial<ProjectInput>) =>
  send("PATCH", `/api/projects/${id}`, change);
export const addService = (id: string, service: ServiceInput) => send("POST", `/api/projects/${id}/services`, service);
export const updateService = (id: string, service: string, change: Partial<ServiceInput>) =>
  send("PATCH", `/api/projects/${id}/services/${service}`, change);
export const removeService = (id: string, service: string, confirm: string) =>
  send<{ left: boolean }>("DELETE", `/api/projects/${id}/services/${service}`, { confirm });
export const setIcon = (id: string, image: Blob) =>
  request(`/api/projects/${id}/icon`, {
    method: "PUT",
    headers: { "Content-Type": "image/png", "X-CSRF-Token": csrfToken },
    body: image,
  });
export const removeIcon = (id: string) => send("DELETE", `/api/projects/${id}/icon`);
export const setTeamRole = (id: string, member: string, role: TeamRole) =>
  send("PUT", `/api/projects/${id}/team/${member}`, { role });
export const removeFromTeam = (id: string, member: string) => send("DELETE", `/api/projects/${id}/team/${member}`);
export const transferProject = (id: string, owner: string) => send("POST", `/api/projects/${id}/transfer`, { owner });
export const trashProject = (id: string) => send("DELETE", `/api/projects/${id}`);
export const restoreProject = (id: string) => send("POST", `/api/projects/${id}/restore`);
export const purgeProject = (id: string, confirm: string) =>
  send<{ left: boolean }>("POST", `/api/projects/${id}/purge`, { confirm });

export const deployService = (id: string, service: string) =>
  send("POST", `/api/projects/${id}/services/${service}/deploy`);
export const stopService = (id: string, service: string) =>
  send("POST", `/api/projects/${id}/services/${service}/stop`);
export const resumeService = (id: string, service: string) =>
  send("POST", `/api/projects/${id}/services/${service}/resume`);
const variablesOf = (id: string, service: string) => `/api/projects/${id}/services/${service}/variables`;
export const fetchVariables = (id: string, service: string) => request<Variables>(variablesOf(id, service));
export const setVariable = (id: string, service: string, name: string, value: string) =>
  send("PUT", variablesOf(id, service), { name, value });
export const removeVariable = (id: string, service: string, name: string) =>
  send("DELETE", variablesOf(id, service), { name });
export const fetchDeployments = (id: string) =>
  request<{ deployments: Deployment[]; problem: string | null; push: Push | null }>(`/api/projects/${id}/deployments`);
export const fetchLogs = (id: string, service: string, source: LogSource) =>
  request<{ lines: LogLine[] }>(`/api/projects/${id}/services/${service}/logs?source=${source}`).then(
    ({ lines }) => lines,
  );
export const chooseHost = (id: string, choice: HostChoice) => send("PUT", `/api/projects/${id}/host`, choice);
/** `left` : le compte n'est plus relié, donc le projet est resté chez l'hébergeur. */
export const leaveHost = (id: string, confirm: string) =>
  send<{ left: boolean }>("DELETE", `/api/projects/${id}/host`, { confirm });
