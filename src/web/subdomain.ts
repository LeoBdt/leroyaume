import { subdomainProblem } from "../core/project-rules";
import type { Project } from "./api";
import { normalize } from "./search";

export const SUBDOMAIN_MAX = 32;

/** Adresse proposée à partir d'un nom. */
export const suggestSubdomain = (name: string): string =>
  normalize(name)
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, SUBDOMAIN_MAX)
    .replace(/^-+|-+$/g, "");

/** Ce qui empêche ce service de prendre cette adresse, ou `null`. */
export function subdomainMessage(value: string, projects: Project[], serviceId?: string): string | null {
  const problem = subdomainProblem(value);
  if (problem === "invalid") {
    return "De 3 à 32 lettres minuscules, chiffres ou tirets, sans tiret au début, à la fin ou doublé.";
  }
  if (problem === "reserved") return "Cette adresse est réservée par le Royaume.";
  const taken = projects.some(({ services }) =>
    services.some(({ id, subdomain }) => id !== serviceId && subdomain === value),
  );
  return taken ? "Cette adresse est déjà prise." : null;
}
