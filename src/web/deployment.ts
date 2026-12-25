import type { Project } from "./api";

/** Hébergeurs et états, tels que l'interface les montre et les filtre. */

export const PROVIDERS = {
  cloudflare: "Cloudflare",
  railway: "Railway",
  vercel: "Vercel",
} as const;
export type Provider = keyof typeof PROVIDERS;
export const PROVIDER_NAMES = Object.keys(PROVIDERS) as Provider[];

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

/** Un projet sans hébergeur n'a jamais été déployé. */
export const deploymentOf = (_project: Pick<Project, "id">): Deployment => ({ provider: null, status: "never" });
