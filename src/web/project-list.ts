import type { Kind } from "../core/project-rules";
import type { Project } from "./api";
import { deploymentOf, type Provider, STATUS_ORDER, type Status } from "./deployment";
import { addressOf } from "./labels";
import { normalize } from "./search";

/** Filtres et tri de la page Projets. */

export interface Filters {
  query: string;
  provider: Provider | "all";
  kind: Kind | "all";
  state: Status | "all" | "mine" | "trash";
}
export type Sort = "recent" | "name" | "state";

export const NO_FILTER: Filters = { query: "", provider: "all", kind: "all", state: "all" };

function matchesState(project: Project, state: Filters["state"]): boolean {
  if (state === "trash") return project.deletedAt !== null;
  if (project.deletedAt !== null) return false;
  if (state === "all") return true;
  return state === "mine" ? project.role !== null : deploymentOf(project).status === state;
}

const urgency = (project: Project) => STATUS_ORDER.indexOf(deploymentOf(project).status);

const COMPARE: Record<Sort, (a: Project, b: Project) => number> = {
  recent: (a, b) => b.updatedAt - a.updatedAt,
  name: (a, b) => a.name.localeCompare(b.name, "fr"),
  state: (a, b) => urgency(a) - urgency(b) || b.updatedAt - a.updatedAt,
};

export function selectProjects(projects: Project[], filters: Filters, sort: Sort): Project[] {
  const wanted = normalize(filters.query.trim());
  return projects
    .filter(
      (project) =>
        matchesState(project, filters.state) &&
        (filters.provider === "all" || deploymentOf(project).provider === filters.provider) &&
        (filters.kind === "all" || project.services.some(({ kind }) => kind === filters.kind)) &&
        normalize(
          [
            project.name,
            project.description,
            ...project.services.map(addressOf),
            project.ownerName,
            project.repository,
          ].join(" "),
        ).includes(wanted),
    )
    .sort(COMPARE[sort]);
}
