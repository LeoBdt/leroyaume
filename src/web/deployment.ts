import { DOCKER } from "../core/detect";
import type { RunStatus } from "../core/hosts/contract";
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
  run: { name: "En cours", plural: "En cours" },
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

/** Un déploiement, tel qu'on le lit dans l'historique. */
export const RUNS = {
  waiting: { name: "En attente", tone: "info" },
  building: { name: "Construction", tone: "info" },
  deploying: { name: "Démarrage", tone: "info" },
  ok: { name: "En ligne", tone: "ok" },
  failed: { name: "Échoué", tone: "bad" },
  removed: { name: "Retiré", tone: "off" },
} as const satisfies Record<RunStatus, { name: string; tone: "ok" | "bad" | "off" | "info" }>;

export const isActive = (status: RunStatus | null) =>
  status === "waiting" || status === "building" || status === "deploying";

/** Il y a quelque chose à éteindre : une version en ligne, ou qui tourne peut-être derrière un échec. */
export const canStop = (status: RunStatus | null) => status === "ok" || status === "failed";

/** Rien ne tourne et rien n'est en pause : jamais déployé, ou en échec. Il n'y a qu'à déployer. */
export const needsDeploy = ({ services }: Pick<Project, "services">) =>
  services.every(({ status }) => status === null || status === "failed");

/** Les actions sur tout un projet, nommées de la même façon partout. */
export function wholeLabels({ services }: Pick<Project, "services">) {
  const again = services.some(({ status }) => status !== null);
  return services.length > 1
    ? { deploy: again ? "Tout redéployer" : "Tout déployer", stop: "Tout arrêter", resume: "Tout relancer" }
    : { deploy: again ? "Redéployer" : "Déployer", stop: "Arrêter", resume: "Relancer" };
}

/** L'état d'un projet est celui de son service qui demande le plus d'attention. */
export function deploymentOf({ host, services }: Pick<Project, "host" | "services">): Deployment {
  const has = (wanted: (status: RunStatus | null) => boolean) => services.some(({ status }) => wanted(status));
  const status: Status = has(isActive)
    ? "run"
    : has((one) => one === "failed")
      ? "bad"
      : has((one) => one === "ok")
        ? "ok"
        : has((one) => one === "removed")
          ? "off"
          : "never";
  return { provider: host?.id ?? null, status };
}

/** Couleur d'un état. */
export const TONES = { bad: "bad", run: "info", off: "off", never: "off", ok: "ok" } as const satisfies Record<
  Status,
  string
>;
