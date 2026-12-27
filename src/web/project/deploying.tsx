import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ApiError,
  type Deployment,
  deployService,
  fetchDeployments,
  messageOf,
  type Project,
  type Push,
  repositoryPage,
  resumeService,
  stopService,
} from "../api";
import { canStop, isActive, PROVIDERS } from "../deployment";
import { Confirm, Icon } from "../ui";
import { insist, watchPause } from "./attempts";

/** Lancer un déploiement et le suivre, depuis n'importe quel onglet du projet. */

type Action = "deploy" | "stop" | "resume";

/**
 * Ce qu'il faut lancer dès que la page d'un projet s'ouvre : il vient d'être créé, ou on l'a demandé dans une liste.
 * Gardé par l'onglet : ouvrir une page le recharge quand une nouvelle version du site est en ligne.
 */
const ASKED_KEY = "demande";
const ASKED_MS = 60_000;
function takeAsked(id: string): Action | null {
  const asked = JSON.parse(sessionStorage.getItem(ASKED_KEY) ?? "null");
  if (asked?.id !== id) return null;
  sessionStorage.removeItem(ASKED_KEY);
  return Date.now() - asked.at < ASKED_MS ? asked.action : null;
}
const GRANTED_MS = 20_000;
const ASKED = "deploiement-demande";
export function askDeploy(id: string, action: Action = "deploy"): void {
  sessionStorage.setItem(ASKED_KEY, JSON.stringify({ id, action, at: Date.now() }));
  window.dispatchEvent(new Event(ASKED));
}

interface Denied {
  /** Les services qui restent à lancer. */
  services: string[];
  /** `trying` : un essai est en cours ou prévu. `stuck` : tous ont échoué. */
  state: "waiting" | "trying" | "stuck";
}

export interface Deploying {
  launching: boolean;
  denied: Denied | null;
  /** `null` : pas encore lu. */
  history: Deployment[] | null;
  /** Le dernier push, s'il n'est pas encore déployé. */
  push: Push | null;
  /** Pourquoi l'état n'a pas pu être relu chez l'hébergeur. */
  problem: string | null;
  /** Lance ces services, ou tous. Demande d'abord confirmation si l'un d'eux a déjà été déployé. */
  start: (services?: string[]) => void;
  /** Éteint ces services, ou tous, une fois confirmé. */
  stop: (services?: string[]) => void;
  /** Rallume ces services tels qu'ils étaient. Ce qui n'est plus là est redéployé. */
  resume: (services: string[]) => void;
  /** L'accès au dépôt vient d'être accepté. */
  granted: boolean;
  /** Ce que la personne doit encore confirmer. */
  asking: { action: "deploy" | "stop"; services: string[] } | null;
  answer: (yes: boolean) => void;
  retry: () => void;
}

export const DeployingContext = createContext<Deploying | null>(null);
export function useDeployingContext(): Deploying {
  const deploying = useContext(DeployingContext);
  if (!deploying) throw new Error("DeployingContext manquant");
  return deploying;
}

export function useDeploying(
  project: Project | undefined,
  reload: () => Promise<unknown>,
  onFailure: (message: string) => void,
  onDone: (message: string) => void,
): Deploying {
  const [launching, setLaunching] = useState(false);
  const [denied, setDenied] = useState<Denied | null>(null);
  const [read, setRead] = useState<Awaited<ReturnType<typeof fetchDeployments>> | null>(null);
  const [round, setRound] = useState(0);
  const [granted, setGranted] = useState(false);
  const [asking, setAsking] = useState<Deploying["asking"]>(null);
  const latest = useRef({ project, reload, onFailure, onDone });
  latest.current = { project, reload, onFailure, onDone };
  const stop = useRef(() => {});
  const running = useRef(false);
  const id = project?.id;

  /** Lance les services l'un après l'autre. Renvoie ceux que l'hébergeur refuse faute d'accès au dépôt. */
  const launch = useCallback(
    async (services: string[], onFirst?: () => void): Promise<string[]> => {
      if (!id || running.current) return [];
      running.current = true;
      setLaunching(true);
      let left: string[] = [];
      for (const [index, service] of services.entries()) {
        try {
          await deployService(id, service);
          if (index === 0) onFirst?.();
        } catch (error) {
          const code = error instanceof ApiError ? error.code : "";
          // Déjà en cours : les autres services, eux, attendent encore.
          if (code === "deploying" && services.length > 1) continue;
          if (code === "host_repository") left = services.slice(index);
          else latest.current.onFailure((error as Error).message);
          break;
        }
      }
      running.current = false;
      setLaunching(false);
      if (left.length < services.length) {
        setRound((current) => current + 1);
        await latest.current.reload().catch(() => {});
      }
      return left;
    },
    [id],
  );

  const begin = useCallback(
    async (services: string[]) => {
      stop.current();
      setDenied(null);
      const left = await launch(services);
      if (left.length > 0) setDenied({ services: left, state: "waiting" });
    },
    [launch],
  );

  const start = useCallback(
    (services?: string[]) => {
      const all = latest.current.project?.services ?? [];
      const chosen = services ?? all.map((service) => service.id);
      const running = all.some(({ id: service, status }) => canStop(status) && chosen.includes(service));
      if (running) setAsking({ action: "deploy", services: chosen });
      else begin(chosen);
    },
    [begin],
  );
  const askStop = useCallback((services?: string[]) => {
    const all = latest.current.project?.services ?? [];
    const chosen = all.filter(({ id: service, status }) => canStop(status) && (services?.includes(service) ?? true));
    if (chosen.length > 0) setAsking({ action: "stop", services: chosen.map((service) => service.id) });
  }, []);
  const halt = async (services: string[]) => {
    if (!id || running.current) return;
    running.current = true;
    setLaunching(true);
    let failure = "";
    for (const service of services) {
      await stopService(id, service).catch((error: Error) => {
        failure ||= error.message;
      });
    }
    running.current = false;
    setLaunching(false);
    setRound((current) => current + 1);
    await latest.current.reload().catch(() => {});
    if (failure) latest.current.onFailure(failure);
    else latest.current.onDone(services.length > 1 ? "Les services sont arrêtés" : "Le service est arrêté");
  };
  const resume = async (services: string[]) => {
    if (!id || running.current) return;
    running.current = true;
    setLaunching(true);
    let failure = "";
    const lost: string[] = [];
    for (const service of services) {
      await resumeService(id, service).catch((error: Error) => {
        if (error instanceof ApiError && error.code === "not_running") lost.push(service);
        else failure ||= error.message;
      });
    }
    running.current = false;
    setLaunching(false);
    setRound((current) => current + 1);
    await latest.current.reload().catch(() => {});
    if (failure) latest.current.onFailure(failure);
    else if (lost.length > 0) begin(lost);
    else latest.current.onDone(services.length > 1 ? "Les services sont relancés" : "Le service est relancé");
  };
  const wake = useRef(resume);
  wake.current = resume;
  const answer = (yes: boolean) => {
    setAsking(null);
    if (!yes || !asking) return;
    if (asking.action === "stop") halt(asking.services);
    else begin(asking.services);
  };

  const waiting = useRef(denied);
  waiting.current = denied;
  const retry = useCallback(() => {
    if (!waiting.current) return;
    stop.current();
    let { services } = waiting.current;
    setDenied({ services, state: "trying" });
    stop.current = insist(
      async () => {
        if (running.current) return false;
        // Le premier service qui part prouve l'accès : inutile d'attendre les autres pour le dire.
        services = await launch(services, () => {
          setDenied(null);
          setGranted(true);
        });
        setDenied(services.length > 0 ? { services, state: "trying" } : null);
        return services.length === 0;
      },
      () => setDenied({ services, state: "stuck" }),
    );
  }, [launch]);

  useEffect(() => {
    if (!granted) return;
    const timer = setTimeout(() => setGranted(false), GRANTED_MS);
    return () => clearTimeout(timer);
  }, [granted]);

  // La personne revient de GitHub : par un autre onglet, ou une autre fenêtre.
  const refused = denied !== null;
  useEffect(() => {
    if (!refused) return;
    let last = 0;
    const back = () => {
      // Les deux signaux arrivent souvent ensemble.
      if (document.visibilityState !== "visible" || Date.now() - last < 1_000) return;
      last = Date.now();
      retry();
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [refused, retry]);
  useEffect(() => () => stop.current(), []);

  const ready = Boolean(project?.access.manage && project.host && project.repository && !project.deletedAt);
  useEffect(() => {
    if (!id || !ready) return;
    const check = () => {
      const action = takeAsked(id);
      if (action === "deploy") start();
      if (action === "stop") askStop();
      if (action === "resume") wake.current(latest.current.project?.services.map((service) => service.id) ?? []);
    };
    check();
    window.addEventListener(ASKED, check);
    return () => window.removeEventListener(ASKED, check);
  }, [id, ready, start, askStop]);

  // Suit l'état tant que la page est visible. `round` relance la lecture juste après un lancement.
  const deployed = Boolean(project?.settings && project.services.some(({ status }) => status !== null));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` n'est pas lu, il relance.
  useEffect(() => {
    if (!id || !deployed) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      clearTimeout(timer);
      if (over || document.visibilityState !== "visible") return;
      const next = await fetchDeployments(id).catch(() => null);
      if (over) return;
      if (next) {
        setRead(next);
        // Les pastilles viennent de la fiche : elle se relit quand un état a changé.
        const moved = latest.current.project?.services.some(({ id: service, status }) => {
          const found = next.deployments.find(({ serviceId }) => serviceId === service);
          return found && found.status !== status;
        });
        if (moved) latest.current.reload().catch(() => {});
      }
      const active = next?.deployments.filter(({ status }) => isActive(status)) ?? [];
      const coming = next?.push?.state === "waiting" ? next.push.at : 0;
      const since = Date.now() - Math.max(coming, ...active.map(({ createdAt }) => createdAt));
      clearTimeout(timer);
      timer = setTimeout(look, watchPause(active.length > 0 || coming > 0, since));
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [id, deployed, round]);

  return {
    launching,
    denied,
    history: read?.deployments ?? (deployed ? null : []),
    problem: read?.problem ?? null,
    push: read?.push ?? null,
    start,
    stop: askStop,
    resume,
    granted,
    asking,
    answer,
    retry,
  };
}

/** Le bouton qui éteint ces services, ou les rallume quand ils sont tous éteints. */
export function usePower(project: Project, services: Project["services"][number][]) {
  const { launching, stop, resume } = useDeployingContext();
  const ids = services.map(({ id }) => id);
  const free = project.access.manage && !launching;
  const off = services.every(({ status }) => status === "removed");
  if (off) {
    const able = free && Boolean(project.host && project.repository);
    return { off, label: "Relancer", icon: "play", able, act: () => resume(ids) } as const;
  }
  const busy = services.some(({ status }) => isActive(status));
  const able = free && !busy && services.some(({ status }) => canStop(status));
  return { off, label: "Arrêter", icon: "pause", able, act: () => stop(ids) } as const;
}

/** Redéployer efface ce que le programme a écrit sur son disque. L'éteindre, non. */
export function DeployConfirm({ project }: { project: Project }) {
  const { asking, answer } = useDeployingContext();
  if (!asking) return null;
  const [only, ...others] = project.services.filter(({ id }) => asking.services.includes(id));
  const name = project.services.length > 1 && others.length === 0 ? only?.name : project.name;
  const stopping = asking.action === "stop";
  const action = stopping ? "Arrêter" : "Redéployer";
  return (
    <Confirm title={`${action} ${name} ?`} action={action} onConfirm={() => answer(true)} onClose={() => answer(false)}>
      <p>
        {stopping
          ? "Plus rien ne répondra jusqu'à la relance."
          : "Les fichiers enregistrés hors d'un volume seront perdus."}
      </p>
    </Confirm>
  );
}

/** Le dernier push : ce qu'il attend, ou pourquoi il n'est pas déployé. */
export function PushBanner({ project }: { project: Project }) {
  const { push } = useDeployingContext();
  if (!push) return null;
  const { commit, state, reason } = push;
  const name = commit.slice(0, 7);
  const ci = reason === "ci" || reason === "ci_failed" || reason === "ci_timeout";
  const text =
    reason === "ci_closed"
      ? "le site n'a pas encore le droit de lire la CI de ce dépôt."
      : state === "blocked"
        ? `pas déployé. ${reason === "ci_failed" ? "La CI a échoué." : reason === "ci_timeout" ? "La CI n'a pas fini en deux heures." : messageOf(reason ?? "")}`
        : reason === "ci"
          ? "attend la fin de la CI."
          : "sera déployé dans un instant.";
  return (
    <div className={state === "blocked" ? "banner bad between wrap" : "banner between wrap"} role="status">
      <span>
        Push <span className="mono">{name}</span> : {text}
      </span>
      {ci && (
        <a
          className="btn"
          href={`https://github.com/${project.repository}/commit/${commit}/checks`}
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="ext" />
          Voir la CI
        </a>
      )}
      {reason === "ci_closed" && (
        <a className="btn" href="https://github.com/settings/installations" target="_blank" rel="noreferrer">
          <Icon name="ext" />
          Autoriser sur GitHub
        </a>
      )}
    </div>
  );
}

/** L'hébergeur ne voit pas le dépôt : où l'ouvrir, et quoi vérifier si ça ne suffit pas. */
export function DeniedBanner({ project }: { project: Project }) {
  const { denied, granted, retry } = useDeployingContext();
  if (!project.host) return null;
  const { id, shared } = project.host;
  const name = PROVIDERS[id];
  if (granted && !denied) {
    return (
      <p className="banner good" role="status">
        <strong>
          {name} a accès à {project.repository}.
        </strong>{" "}
        Le déploiement est lancé.
      </p>
    );
  }
  if (!denied) return null;
  // Le compte d'une autre personne : elle seule peut le relier à GitHub.
  const page =
    shared || project.role === "proprietaire" ? repositoryPage(id, shared) : (project.installUrl ?? undefined);
  return (
    <div className="banner denied" role="status">
      <div>
        <strong>
          {name} n'a pas accès à {project.repository}
        </strong>
        {denied.state === "stuck" ? (
          <ul>
            <li>Sur GitHub, vérifie que ce dépôt est bien coché pour {name}.</li>
            <li>
              Si {name} affiche une erreur, connecte-toi d'abord à {name} dans ce navigateur.
            </li>
          </ul>
        ) : (
          <p>
            {denied.state === "trying"
              ? "Vérification de l'accès…"
              : "Dès que tu reviens de GitHub, le déploiement part."}
          </p>
        )}
      </div>
      <div className="flex wrap">
        <a className="btn pri" href={page} target="_blank" rel="noreferrer">
          <Icon name="ext" />
          Autoriser {name} sur GitHub
        </a>
        {denied.state === "stuck" && (
          <button type="button" className="btn" onClick={retry}>
            <Icon name="refresh" />
            Réessayer
          </button>
        )}
      </div>
    </div>
  );
}
