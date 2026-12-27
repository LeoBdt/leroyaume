import type { Program } from "../../core/detect";
import {
  BUILD_COMMAND_MAX,
  cleanFolder,
  cleanText,
  cleanWatch,
  type Kind,
  runsAlwaysOn,
  SERVICE_NAME_MAX,
} from "../../core/project-rules";
import type { Project, Service, ServiceInput } from "../api";
import { subdomainMessage } from "../subdomain";

/** Un service en cours de saisie, à la création d'un projet comme dans ses réglages. */
export interface ServiceDraft {
  /** L'identifiant du service, ou une valeur provisoire tant qu'il n'existe pas. */
  key: string;
  name: string;
  kind: Kind;
  reachable: boolean;
  subdomain: string;
  /** Garde un processus allumé. Déduit du type et du dépôt, jamais demandé. */
  alwaysOn: boolean;
  folder: string;
  buildCommand: string;
  /** Dossiers dont un changement redéploie le service. */
  watch: string;
}

/** Choisir un type règle les deux propriétés qui en dépendent. */
export const ofKind = (kind: Kind) => ({ kind, reachable: kind !== "bot", alwaysOn: runsAlwaysOn(kind) });

let next = 0;
export const newService = (name: string, kind: Kind, subdomain = ""): ServiceDraft => ({
  key: `nouveau-${next++}`,
  name,
  ...ofKind(kind),
  subdomain,
  folder: "",
  buildCommand: "",
  watch: "",
});

export const ofProgram = ({ name, folder, kind, alwaysOn, build }: Program, subdomain: string): ServiceDraft => ({
  ...newService(name, kind, subdomain),
  alwaysOn,
  folder,
  buildCommand: build ?? "",
});

export const ofService = (service: Service, suggestion: string): ServiceDraft => ({
  key: service.id,
  name: service.name,
  kind: service.kind,
  reachable: service.subdomain !== null,
  subdomain: service.subdomain ?? suggestion,
  alwaysOn: service.alwaysOn ?? false,
  folder: service.folder ?? "",
  buildCommand: service.buildCommand ?? "",
  watch: service.watch ?? "",
});

/** Ce qui sera envoyé, sous la forme que le site attend. */
export const toServiceInput = (draft: ServiceDraft): ServiceInput => ({
  name: draft.name.trim(),
  kind: draft.kind,
  subdomain: draft.reachable ? draft.subdomain : null,
  alwaysOn: draft.alwaysOn,
  folder: cleanFolder(draft.folder) ?? draft.folder,
  buildCommand: draft.buildCommand.trim() || null,
  watch: cleanWatch(draft.watch) ?? draft.watch,
});

export interface ServiceProblems {
  name: string | null;
  subdomain: string | null;
  folder: string | null;
  buildCommand: string | null;
  watch: string | null;
}

export function serviceProblems(
  draft: ServiceDraft,
  siblings: readonly Pick<ServiceDraft, "key" | "name" | "reachable" | "subdomain">[],
  projects: Project[],
): ServiceProblems {
  const others = siblings.filter(({ key }) => key !== draft.key);
  const name = draft.name.trim().toLowerCase();
  const shared = others.some(({ reachable, subdomain }) => reachable && subdomain === draft.subdomain);
  return {
    name:
      cleanText(draft.name, 1, SERVICE_NAME_MAX) === null
        ? `Entre 1 et ${SERVICE_NAME_MAX} caractères.`
        : others.some((other) => other.name.trim().toLowerCase() === name)
          ? "Un autre service porte déjà ce nom."
          : null,
    subdomain: !draft.reachable
      ? null
      : shared
        ? "Un autre service a déjà cette adresse."
        : subdomainMessage(draft.subdomain, projects, draft.key),
    folder: cleanFolder(draft.folder) === null ? "Ce n'est pas un dossier du dépôt." : null,
    buildCommand:
      draft.buildCommand.trim() && cleanText(draft.buildCommand, 1, BUILD_COMMAND_MAX) === null
        ? "Une seule ligne."
        : null,
    watch: cleanWatch(draft.watch) === null ? WATCH_PROBLEM : null,
  };
}

export const WATCH_PROBLEM = "Des dossiers du dépôt, séparés par une virgule.";

export const hasProblem = (problems: object): boolean => Object.values(problems).some(Boolean);
