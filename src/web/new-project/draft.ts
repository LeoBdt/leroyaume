import type { Program } from "../../core/detect";
import { cleanText, DESCRIPTION_MAX, type Kind, NAME_MAX } from "../../core/project-rules";
import type { Detection, NewProjectInput, Project, Repository } from "../api";
import type { IconChoice } from "../icon";
import {
  hasProblem,
  newService,
  ofKind,
  ofProgram,
  type ServiceDraft,
  type ServiceProblems,
  serviceProblems,
  toServiceInput,
} from "../services/draft";
import { suggestSubdomain } from "../subdomain";

/** Projet en cours de création. Rien n'est envoyé avant la dernière étape. */
export interface Draft {
  repository: Repository | null;
  /** `null` tant que le dépôt n'a pas été lu, ou s'il n'a pas pu l'être. */
  detection: Detection | null;
  services: [ServiceDraft, ...ServiceDraft[]];
  /** Services décochés : ils ne seront pas créés. */
  skipped: readonly string[];
  name: string;
  description: string;
  private: boolean;
  /** Images trouvées dans le dépôt, et celle qui est choisie. */
  icons: readonly string[];
  icon: IconChoice | null;
  /** Où le projet tournera. `undefined` : pas encore regardé, le site propose le compte de la personne. */
  host?: NonNullable<Project["host"]> | null;
}

/** Changer de type, en gardant ce que montre le dépôt : un site peut avoir son propre serveur. */
export function chooseKind(kind: Kind, detection: Detection | null) {
  const served = detection?.programs.some((program) => program.kind === kind && program.alwaysOn);
  return { ...ofKind(kind), ...(served && { alwaysOn: true }) };
}

export const emptyDraft = (): Draft => ({
  repository: null,
  detection: null,
  services: [newService("site", "site")],
  skipped: [],
  name: "",
  description: "",
  private: false,
  icons: [],
  icon: null,
});

const shortName = (repository: Repository) => repository.name.split("/")[1] ?? "";

/** Choisir un dépôt propose un nom et une adresse. */
export function ofRepository(repository: Repository): Draft {
  const short = shortName(repository);
  const words = short.split(/[-_.]+/).filter(Boolean);
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return {
    ...emptyDraft(),
    repository,
    services: [newService("site", "site", suggestSubdomain(short))],
    name: name.slice(0, NAME_MAX).trim(),
  };
}

/** Un service par programme trouvé. Le premier site prend l'adresse du projet, les autres y ajoutent leur nom. */
export function withDetection(draft: Draft, detection: Detection): Draft {
  const short = draft.repository ? shortName(draft.repository) : "";
  // Le site principal d'abord : il prend l'adresse la plus courte.
  const order = ({ kind, name }: Program) =>
    kind === "site" ? (/^(web|www|site|app|front)/i.test(name) ? 0 : 1) : kind === "api" ? 2 : 3;
  const [first, ...others] = detection.programs.toSorted((a, b) => order(a) - order(b));
  if (!first) return { ...draft, detection };
  return {
    ...draft,
    detection,
    services: [
      ofProgram(first, suggestSubdomain(short)),
      ...others.map((program) => ofProgram(program, suggestSubdomain(`${short}-${program.name}`))),
    ],
  };
}

export const keptServices = ({ services, skipped }: Draft) => services.filter(({ key }) => !skipped.includes(key));

export interface Problems {
  name: string | null;
  description: string | null;
  services: Record<string, ServiceProblems>;
}

export function problemsOf(draft: Draft, projects: Project[]): Problems {
  const kept = keptServices(draft);
  return {
    name: cleanText(draft.name, 2, NAME_MAX) === null ? `Entre 2 et ${NAME_MAX} caractères.` : null,
    description:
      cleanText(draft.description, 0, DESCRIPTION_MAX) === null
        ? `${DESCRIPTION_MAX} caractères au maximum, sur une seule ligne.`
        : null,
    services: Object.fromEntries(
      draft.services.map((service) => [service.key, serviceProblems(service, kept, projects)]),
    ),
  };
}

/** Vrai si au moins un service est gardé et que tous ceux qui le sont peuvent être créés. */
export function servicesReady(draft: Draft, problems: Problems): boolean {
  const kept = keptServices(draft);
  return kept.length > 0 && !kept.some(({ key }) => hasProblem(problems.services[key] ?? {}));
}

/** Ce qui sera envoyé, sous la forme que le site attend. */
export const toInput = (draft: Draft): NewProjectInput => ({
  name: draft.name.trim(),
  description: draft.description.trim(),
  repository: draft.repository?.name ?? null,
  branch: draft.repository?.defaultBranch ?? "main",
  private: draft.private,
  services: keptServices(draft).map(toServiceInput),
  host: draft.host ?? null,
});
