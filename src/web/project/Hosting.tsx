import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LogLine, LogSource } from "../../core/hosts/contract";
import { type Deployment, fetchLogs, messageOf, type Project } from "../api";
import { deploymentOf, isActive, PROVIDERS, RUNS } from "../deployment";
import { formatAgo } from "../labels";
import { StatusPill } from "../ProjectCard";
import { usePhone } from "../phone";
import { Link } from "../router";
import { CardHead, Empty, Icon, Loading, Pill, Search, Segments, Tag } from "../ui";
import { type Context, NOUNS } from "./context";
import { useDeployingContext } from "./deploying";

/** Déploiements, journaux et variables : ce qui se lit chez l'hébergeur. */

/** Lance tout le projet. Tant qu'il manque un hébergeur ou un dépôt, mène là où ils se choisissent. */
export function DeployButton({ project }: { project: Project }) {
  const { launching, start, resume } = useDeployingContext();
  const missing = !project.host ? "Choisir un hébergeur" : !project.repository && "Lier un dépôt";
  if (missing) {
    return (
      <Link className="btn gold" href={`/projets/${project.id}/reglages`}>
        <Icon name="gear" />
        {missing}
      </Link>
    );
  }
  const several = project.services.length > 1;
  const again = project.services.every(({ status }) => status !== null);
  const off = project.services.every(({ status }) => status === "removed");
  const label = off
    ? several
      ? "Tout relancer"
      : "Relancer"
    : several
      ? again
        ? "Tout redéployer"
        : "Tout déployer"
      : again
        ? "Redéployer"
        : "Déployer";
  const active = project.services.every(({ status }) => isActive(status));
  return (
    <button
      type="button"
      className="btn gold"
      disabled={!project.access.manage || launching || active}
      onClick={() => (off ? resume(project.services.map(({ id }) => id)) : start())}
    >
      <Icon name={off ? "play" : "up"} />
      {launching ? "Lancement…" : label}
    </button>
  );
}

function duration({ createdAt, finishedAt }: Deployment): string {
  if (finishedAt === null) return "—";
  const seconds = Math.max(1, Math.round((finishedAt - createdAt) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")}`;
}

/** « Retiré » : remplacé par une version plus récente. La dernière d'un service, elle, est seulement arrêtée. */
function RunPill({ run }: { run: Deployment }) {
  const { history } = useDeployingContext();
  const current = history?.find(({ serviceId }) => serviceId === run.serviceId)?.id === run.id;
  const { tone, name } = RUNS[run.status];
  return <Pill tone={tone}>{current && run.status === "removed" ? "Arrêté" : name}</Pill>;
}
const byWhom = ({ actorName }: Deployment, project: Project) =>
  actorName ?? (project.host ? PROVIDERS[project.host.id] : "—");
const change = ({ message, commit, status }: Deployment) =>
  message ?? (commit ? "Sans message" : isActive(status) ? "En attente de l'hébergeur" : "—");

/** Le dernier déploiement du projet, en tête de son aperçu. */
export function LastDeployment({ details: { project }, service }: Context) {
  const { history } = useDeployingContext();
  const [last] = history ?? [];
  const several = project.services.length > 1;
  if (history && !last) {
    return (
      <section className="card" aria-label="Dernier déploiement">
        <Empty icon="up" title="Jamais déployé">
          Lance le premier déploiement pour mettre {several ? "les services" : NOUNS[service.kind].the} en ligne.
          <DeployButton project={project} />
        </Empty>
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="last-title">
      <CardHead id="last-title" title="Dernier déploiement">
        {last && <RunPill run={last} />}
      </CardHead>
      {!last ? (
        <Loading />
      ) : (
        <div className="between wrap">
          <div className="t">
            <strong>{change(last)}</strong>
            <p className="soft">
              {several && `${last.serviceName} · `}
              {last.commit && <span className="mono">{last.commit.slice(0, 7)} · </span>}
              {byWhom(last, project)}, {formatAgo(last.createdAt)}
            </p>
          </div>
          <Link className="btn" href={`/projets/${project.id}/${last.status === "ok" ? "deploiements" : "journaux"}`}>
            {last.status === "ok" ? "Historique" : "Journaux"}
          </Link>
        </div>
      )}
    </section>
  );
}

export function Deployments({ details: { project } }: Context) {
  const { history, problem } = useDeployingContext();
  const phone = usePhone();
  const several = project.services.length > 1;
  if (!history) return <Loading />;
  if (history.length === 0) {
    return (
      <section className="card" aria-label="Déploiements">
        <Empty icon="clock" title="Aucun déploiement">
          <DeployButton project={project} />
        </Empty>
      </section>
    );
  }
  return (
    <>
      {problem && <p className="banner bad">{messageOf(problem)}</p>}
      {phone ? (
        <ul className="plist" aria-label="Déploiements">
          {history.map((run) => (
            <li key={run.id} className="prow">
              <span className="t">
                <strong className="trunc">{change(run)}</strong>
                <small className="trunc">
                  {several && `${run.serviceName} · `}
                  {byWhom(run, project)}, {formatAgo(run.createdAt)}
                </small>
              </span>
              <RunPill run={run} />
            </li>
          ))}
        </ul>
      ) : (
        <section className="card flush" aria-label="Déploiements">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {several && <th>Service</th>}
                  <th>Changement</th>
                  <th>Par</th>
                  <th>Quand</th>
                  <th>Durée</th>
                  <th>État</th>
                </tr>
              </thead>
              <tbody>
                {history.map((run) => (
                  <tr key={run.id}>
                    {several && <td className="nowrap">{run.serviceName}</td>}
                    <td>
                      <div className="trunc change">{change(run)}</div>
                      {run.commit && <span className="mono soft">{run.commit.slice(0, 7)}</span>}
                    </td>
                    <td className="nowrap">{byWhom(run, project)}</td>
                    <td className="soft nowrap">{formatAgo(run.createdAt)}</td>
                    <td className="mono soft nowrap">{duration(run)}</td>
                    <td>
                      <RunPill run={run} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

const HOUR = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Relit les lignes tant que la page est visible. `null` : pas encore lues. */
function useLines(project: Project, service: Context["service"], source: LogSource, paused: boolean) {
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { status } = service;
  // biome-ignore lint/correctness/useExhaustiveDependencies: un autre journal ne garde pas les lignes du précédent.
  useEffect(() => setLines(null), [source]);
  useEffect(() => {
    if (status === null || paused) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      clearTimeout(timer);
      if (over || document.visibilityState !== "visible") return;
      try {
        const next = await fetchLogs(project.id, service.id, source);
        if (over) return;
        setLines(next);
        setError(null);
      } catch (failure) {
        if (over) return;
        // Les lignes déjà lues restent affichées.
        setError((failure as Error).message);
      }
      clearTimeout(timer);
      if (source === "run" || isActive(status)) timer = setTimeout(look, isActive(status) ? 5_000 : 10_000);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [project.id, service.id, source, status, paused]);
  return { lines, error };
}

function download(name: string, lines: LogLine[]): void {
  const text = lines.map(({ at, text: line }) => `${new Date(at).toISOString()} ${line}`).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `${name}.log` });
  link.click();
  URL.revokeObjectURL(url);
}

function Lines({ lines }: { lines: LogLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: suit l'arrivée des lignes, sauf si la personne remonte.
  useLayoutEffect(() => {
    if (box.current && atEnd.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  return (
    <section
      ref={box}
      className="log"
      aria-label="Journal"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: se fait défiler au clavier.
      tabIndex={0}
      onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
        atEnd.current = scrollHeight - scrollTop - clientHeight < 34;
      }}
    >
      {lines.map(({ at, text, error }, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: deux lignes peuvent être identiques.
        <div key={`${at}-${index}`} className={error ? "bad" : undefined}>
          <time>{HOUR.format(at)}</time> {text}
        </div>
      ))}
    </section>
  );
}

export function Logs({ details: { project }, service }: Context) {
  const { status } = service;
  // Ce qu'on vient chercher : pourquoi la construction bloque, ou ce que dit le programme en marche.
  const [chosen, setSource] = useState<LogSource | null>(null);
  const source = chosen ?? (status === "ok" || status === null || status === "removed" ? "run" : "build");
  const [level, setLevel] = useState<"all" | "errors">("all");
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const [cleared, setCleared] = useState(0);
  const phone = usePhone();
  const { lines, error } = useLines(project, service, source, paused);
  const shown = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    return (lines ?? []).filter(
      (line) =>
        (source === "build" || line.at > cleared) &&
        (level === "all" || line.error) &&
        (!wanted || line.text.toLowerCase().includes(wanted)),
    );
  }, [lines, query, level, cleared, source]);
  const filtered = Boolean(query.trim() || level === "errors" || (cleared && source === "run"));
  const { The } = NOUNS[service.kind];

  const tools = (
    <div className="end-group center">
      {status === null ? (
        <Pill tone="off">Jamais déployé</Pill>
      ) : (
        <StatusPill project={{ host: project.host, services: [service] }} />
      )}
      {source === "run" && (
        <>
          <button type="button" className="btn sm" disabled={status === null} onClick={() => setPaused(!paused)}>
            <Icon name={paused ? "refresh" : "pause"} />
            {paused ? "Reprendre" : "Pause"}
          </button>
          <button
            type="button"
            className="btn sm"
            disabled={shown.length === 0}
            onClick={() => setCleared(lines?.at(-1)?.at ?? 0)}
          >
            Effacer l'affichage
          </button>
        </>
      )}
      <button
        type="button"
        className="btn sm"
        disabled={shown.length === 0}
        onClick={() => download(`${service.name}-${source}`, shown)}
      >
        Télécharger
      </button>
    </div>
  );
  const empty =
    status === null ? (
      `${The} n'a jamais été ${service.kind === "api" ? "déployée" : "déployé"}.`
    ) : filtered && lines && lines.length > 0 ? (
      <button
        type="button"
        className="btn"
        onClick={() => {
          setQuery("");
          setLevel("all");
          setCleared(0);
        }}
      >
        Tout réafficher
      </button>
    ) : null;
  return (
    <>
      <div className="filters">
        <Segments
          label="Journal affiché"
          value={source}
          options={[
            ["run", "Exécution"],
            ["build", "Build"],
          ]}
          onChange={setSource}
        />
        <Search label="Filtrer les lignes" placeholder="Filtrer les lignes…" value={query} onChange={setQuery} />
        <Segments
          label="Niveau"
          value={level}
          options={[
            ["all", "Tout"],
            ["errors", "Erreurs"],
          ]}
          onChange={setLevel}
        />
        {!phone && tools}
      </div>
      {error && <p className="banner bad">{error}</p>}
      {shown.length > 0 ? (
        <Lines key={source} lines={shown} />
      ) : (
        <section className="card" aria-label="Journal">
          {status !== null && !lines && !error ? (
            <Loading />
          ) : (
            <Empty icon="term" title="Aucune ligne à afficher">
              {empty}
            </Empty>
          )}
        </section>
      )}
      {/* Sur téléphone, les lignes passent avant les outils. */}
      {phone && tools}
      <p className="hint below">
        {shown.length} ligne{shown.length > 1 ? "s" : ""} ·{" "}
        {source === "build" ? "journal de build du dernier déploiement" : "journal d'exécution"}. Les agents lisent les
        mêmes lignes avec <span className="mono">deploy.logs</span>.
      </p>
    </>
  );
}

export function Variables({ details: { project } }: Context) {
  const { provider } = deploymentOf(project);
  return (
    <>
      <section className="card flush" aria-labelledby="variables-title">
        <CardHead id="variables-title" title="Variables d'environnement">
          {provider && <Tag>{PROVIDERS[provider]}</Tag>}
        </CardHead>
        <Empty
          icon="key"
          title={project.hosted && provider ? `Réglées chez ${PROVIDERS[provider]}` : "Aucune variable"}
        >
          Clés d'API, adresses de base de données, réglages : tout ce que le projet lit au démarrage.
        </Empty>
      </section>
      <p className="hint below">Le site montre les noms, jamais les valeurs. Elles se règlent chez l'hébergeur.</p>
    </>
  );
}
