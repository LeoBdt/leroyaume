import { DOCKER } from "../core/detect";
import type { Project } from "./api";

/** Hébergeurs et états, tels que l'interface les montre et les filtre. */

export const PROVIDERS = {
  cloudflare: "Cloudflare",
  railway: "Railway",
  vercel: "Vercel",
} as const;
export type Provider = keyof typeof PROVIDERS;
export const PROVIDER_NAMES = Object.keys(PROVIDERS) as Provider[];

/** Où un projet peut tourner. `always` : l'hébergeur garde un processus allumé. */
export const HOSTS = [
  { id: "cloudflare", name: "Cloudflare", kind: "Sites et fonctions", always: false },
  { id: "railway", name: "Railway", kind: "Conteneurs, bots, bases", always: true },
  { id: "vercel", name: "Vercel", kind: "Sites React et Next", always: false },
  { id: "fly", name: "Fly.io", kind: "Conteneurs par image", always: true },
  { id: "vps", name: "Serveur du Royaume", kind: "Un VPS à nous", always: true },
] as const;
export type HostId = (typeof HOSTS)[number]["id"];

/** Le compte qui fait tourner un projet, tel qu'on le nomme. */
export const accountName = (shared: boolean) => (shared ? "Compte du Royaume" : "Mon compte");

/** Hébergeur conseillé d'après ce que contient le dépôt. */
export function suggestHost(stack: readonly string[], alwaysOn: boolean): HostId {
  if (alwaysOn || stack.includes(DOCKER)) return "railway";
  return stack.includes("Next.js") ? "vercel" : "cloudflare";
}

export const STATUSES = {
  bad: { name: "En échec", plural: "En échec" },
  off: { name: "Arrêté", plural: "Arrêtés" },
  never: { name: "Jamais déployé", plural: "Jamais déployés" },
  ok: { name: "En ligne", plural: "En ligne" },
} as const;
export type Status = keyof typeof STATUSES;

/** Du plus urgent au plus calme : l'ordre du tri par état. */
export const STATUS_ORDER = Object.keys(STATUSES) as Status[];

export interface Deployment {
  provider: Provider | null;
  status: Status;
}

/** Rien n'est encore mis en ligne depuis le site : un projet n'a jamais été déployé. */
export const deploymentOf = (project: Pick<Project, "host">): Deployment => ({
  provider: project.host?.id ?? null,
  status: "never",
});
