import { cleanText, DESCRIPTION_MAX, type Kind, NAME_MAX, runsAlwaysOn } from "../../core/project-rules";
import type { Detection, Project, ProjectInput, Repository } from "../api";
import { subdomainMessage, suggestSubdomain } from "../subdomain";

/** Projet en cours de création. Rien n'est envoyé avant la dernière étape. */
export interface Draft {
  repository: Repository | null;
  /** `null` tant que le dépôt n'a pas été lu, ou s'il n'a pas pu l'être. */
  detection: Detection | null;
  kind: Kind;
  reachable: boolean;
  alwaysOn: boolean;
  name: string;
  description: string;
  subdomain: string;
  private: boolean;
}

/** Choisir un type règle les deux propriétés qui en dépendent. */
export const ofKind = (kind: Kind) => ({ kind, reachable: kind !== "bot", alwaysOn: runsAlwaysOn(kind) });

/** Le même choix, corrigé par ce que montre le dépôt : un site peut avoir son propre serveur. */
export function chooseKind(kind: Kind, detection: Detection | null) {
  const served =
    detection?.kind === kind
      ? detection.alwaysOn
      : detection?.programs.some((program) => program.kind === kind && program.alwaysOn);
  return { ...ofKind(kind), alwaysOn: served || runsAlwaysOn(kind) };
}

export const EMPTY: Draft = {
  repository: null,
  detection: null,
  ...ofKind("site"),
  name: "",
  description: "",
  subdomain: "",
  private: false,
};

/** Choisir un dépôt propose un nom et une adresse. */
export function ofRepository(repository: Repository): Draft {
  const short = repository.name.split("/")[1] ?? "";
  const words = short.split(/[-_.]+/).filter(Boolean);
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return { ...EMPTY, repository, name: name.slice(0, NAME_MAX).trim(), subdomain: suggestSubdomain(short) };
}

export interface Problems {
  name: string | null;
  description: string | null;
  subdomain: string | null;
}

export function problemsOf(draft: Draft, projects: Project[]): Problems {
  return {
    name: cleanText(draft.name, 2, NAME_MAX) === null ? `Entre 2 et ${NAME_MAX} caractères.` : null,
    description:
      cleanText(draft.description, 0, DESCRIPTION_MAX) === null
        ? `${DESCRIPTION_MAX} caractères au maximum, sur une seule ligne.`
        : null,
    subdomain: draft.reachable ? subdomainMessage(draft.subdomain, projects) : null,
  };
}

/** Ce qui sera envoyé, sous la forme que le site attend. */
export const toInput = (draft: Draft): Partial<ProjectInput> => ({
  name: draft.name.trim(),
  description: draft.description.trim(),
  kind: draft.kind,
  repository: draft.repository?.name ?? null,
  branch: draft.repository?.defaultBranch ?? "main",
  buildCommand: draft.detection?.buildCommand ?? null,
  alwaysOn: draft.alwaysOn,
  subdomain: draft.reachable ? draft.subdomain : null,
  private: draft.private,
});
