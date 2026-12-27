import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  fetchProject,
  KEYS,
  type Member,
  type MemberSummary,
  type Project,
  type ProjectDetails,
} from "./api";
import { arrive, lastKnown, refresh } from "./cache";
import { deploymentOf, STATUSES } from "./deployment";
import { addressOf, formatDate, mainService, reachedAt } from "./labels";
import { KindTags, PrivateMark, PrivateTag, ProviderTag, StatusDot, StatusPill } from "./ProjectCard";
import { ProjectMenu } from "./ProjectMenu";
import { BottomBar, TopActions, TopIdentity, usePhone } from "./phone";
import type { Context } from "./project/context";
import { Domains } from "./project/Domains";
import { DeniedBanner, DeployConfirm, DeployingContext, PushBanner, useDeploying } from "./project/deploying";
import { Deployments, Logs, MainAction } from "./project/Hosting";
import { Overview } from "./project/Overview";
import { Services } from "./project/Services";
import { Settings } from "./project/Settings";
import { Team } from "./project/Team";
import { Variables } from "./project/Variables";
import { Link } from "./router";
import {
  Avatar,
  CardHead,
  CopyButton,
  Icon,
  type IconName,
  Loading,
  Notice,
  ProjectIcon,
  Select,
  Tabs,
  Toast,
} from "./ui";

export const PROJECT_TABS = {
  "": { label: "Aperçu", icon: "eye", View: Overview },
  services: { label: "Services", icon: "box", View: Services },
  deploiements: { label: "Déploiements", icon: "up", View: Deployments },
  journaux: { label: "Journaux", icon: "term", View: Logs, byService: true },
  variables: { label: "Variables", icon: "key", View: Variables, byService: true },
  domaines: { label: "Domaines", icon: "globe", View: Domains, byService: true },
  equipe: { label: "Équipe", icon: "users", View: Team },
  reglages: { label: "Réglages", icon: "gear", View: Settings },
} as const satisfies Record<string, { label: string; icon: IconName; View: unknown; byService?: true }>;
/** L'adresse de l'aperçu sur téléphone, où celle du projet montre la liste de ses pages. */
export const OVERVIEW = "apercu";
export type ProjectTab = keyof typeof PROJECT_TABS;
export const isProjectTab = (value: string): value is ProjectTab => Object.hasOwn(PROJECT_TABS, value);

const TOAST_MS = 4000;

/** Les actions du projet, les mêmes en haut de sa page et en bas de l'écran du téléphone. */
function actionsOf(project: Project) {
  const { kind, url, ...main } = mainService(project);
  const address = url ?? addressOf(main);
  if (project.deletedAt !== null) return [];
  return [
    kind === "site" && url && main.status === "ok" && (
      <a className="btn" href={`https://${url}`} target="_blank" rel="noreferrer" key="open">
        <Icon name="ext" />
        Voir le site
      </a>
    ),
    kind === "api" && address && <CopyButton key="copy" text={`https://${address}`} label="Copier l'adresse" />,
    project.access.details && <MainAction key="main" project={project} />,
  ].filter(Boolean);
}

/** L'en-tête sur téléphone : le projet et son adresse. Ses états et ses pages sont dans la liste dessous. */
function Hero({ project }: { project: Project }) {
  const actions = actionsOf(project);
  return (
    <>
      {project.deletedAt === null && (
        <TopActions>
          <ProjectMenu project={project} here />
        </TopActions>
      )}
      <TopIdentity>
        <ProjectIcon id={project.id} name={project.name} icon={project.icon} />
        <div className="t">
          <span className="name">
            <h1 className="trunc">{project.name}</h1>
            {project.private && <PrivateMark />}
          </span>
          <p className="soft trunc">{reachedAt(mainService(project)) ?? "sans adresse publique"}</p>
        </div>
      </TopIdentity>
      {project.description && <p className="soft about">{project.description}</p>}
      {actions.length > 0 && <BottomBar>{actions}</BottomBar>}
    </>
  );
}

/** L'ordre de la liste sur téléphone. Les déploiements sont derrière la rangée de l'état. */
const HUB_ORDER: ProjectTab[] = ["", "services", "journaux", "domaines", "variables", "equipe", "reglages"];

/** Les pages du projet en liste, sur téléphone : chacune a son adresse. */
function Hub({ project, team }: { project: Project; team: number | undefined }) {
  const base = `/projets/${project.id}`;
  const { status } = deploymentOf(project);
  const counts: Partial<Record<ProjectTab, number | undefined>> = {
    services: project.services.length,
    domaines: project.services.filter(({ subdomain }) => subdomain).length,
    equipe: team,
  };
  return (
    <>
      <div className="plist">
        <Link className="prow" href={`${base}/deploiements`}>
          <StatusDot project={project} />
          <span className="t">
            <strong>{STATUSES[status].name}</strong>
            <small>Déploiements</small>
          </span>
          <Icon name="chevron" />
        </Link>
      </div>
      <nav className="plist" aria-label="Sections du projet">
        {HUB_ORDER.filter((key) => key !== "services" || project.services.length > 1).map((key) => (
          <Link className="prow" key={key} href={`${base}/${key || OVERVIEW}`}>
            <Icon name={PROJECT_TABS[key].icon} />
            <strong className="t">{PROJECT_TABS[key].label}</strong>
            {counts[key] !== undefined && <span className="soft">{counts[key]}</span>}
            <Icon name="chevron" />
          </Link>
        ))}
      </nav>
    </>
  );
}

function Header({ project }: { project: Project }) {
  const main = mainService(project);
  const address = reachedAt(main);
  const actions = actionsOf(project);
  return (
    <header className="head">
      <ProjectIcon id={project.id} name={project.name} icon={project.icon} large />
      <div className="ident">
        <div className="flex wrap">
          <h1>{project.name}</h1>
          <StatusPill project={project} />
          <KindTags project={project} />
          <ProviderTag provider={deploymentOf(project).provider} />
          {project.private && <PrivateTag />}
        </div>
        <p className="sub">{project.description || "Pas encore de description."}</p>
        <p className="mono soft where">
          {address ? `https://${address}` : "sans adresse publique"}
          {project.repository && ` · ${project.repository}`}
        </p>
      </div>
      {project.deletedAt === null && (
        <div className="acts flex">
          {actions}
          <ProjectMenu project={project} here />
        </div>
      )}
    </header>
  );
}

/** Ce que voit quelqu'un qui n'est pas dans l'équipe. */
const PublicSheet = ({ project }: { project: Project }) => (
  <section className="card" aria-labelledby="public-title">
    <CardHead id="public-title" title="Fiche" />
    <dl className="kv">
      <dt>Type</dt>
      <dd className="flex">
        <KindTags project={project} />
      </dd>
      <dt>Adresse</dt>
      <dd className="mono">
        {project.services.some(({ subdomain }) => subdomain)
          ? project.services
              .filter(({ subdomain }) => subdomain)
              .map((service) => <div key={service.id}>{addressOf(service)}</div>)
          : "—"}
      </dd>
      <dt>Responsable</dt>
      <dd>
        <Link className="flex" href={`/membres/${project.ownerId}`}>
          <Avatar id={project.ownerId} name={project.ownerName} size="sm" />
          {project.ownerName}
        </Link>
      </dd>
      <dt>Créé le</dt>
      <dd>{formatDate(project.createdAt)}</dd>
    </dl>
  </section>
);

export function ProjectPage(props: {
  id: string;
  tab: ProjectTab;
  /** Sur téléphone, à l'adresse du projet : la liste de ses pages tient lieu d'onglets. */
  hub: boolean;
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  onChanged: () => Promise<void>;
}) {
  const { id, tab, hub, projects, onChanged } = props;
  const phone = usePhone();
  const [details, setDetails] = useState(() => lastKnown<ProjectDetails>(KEYS.project(id)));
  const [chosen, setChosen] = useState<string | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ bad: boolean; text: string } | null>(null);

  const load = useCallback(() => refresh(KEYS.project(id), () => fetchProject(id)).then(setDetails), [id]);
  useEffect(() => {
    arrive(KEYS.project(id), () => fetchProject(id)).then(setDetails, setFailure);
  }, [id]);
  // Une réussite s'efface seule. Une erreur reste jusqu'à ce qu'on la ferme.
  useEffect(() => {
    if (!toast || toast.bad) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const act: Context["act"] = async (action, done) => {
    setBusy(true);
    setToast(null);
    try {
      const warning = await action();
      if (typeof warning === "string") setToast({ bad: true, text: warning });
      else if (done) setToast({ bad: false, text: done });
      await Promise.all([
        onChanged(),
        // Après une suppression ou un départ, le projet peut ne plus être visible : ce n'est pas une erreur.
        load().catch((error) => {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }),
      ]);
      return true;
    } catch (error) {
      setToast({ bad: true, text: (error as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // La liste contient déjà la fiche : seules l'équipe et l'activité restent à lire.
  const project = details?.project ?? projects.find((candidate) => candidate.id === id);
  const deploying = useDeploying(
    project,
    () => Promise.all([load(), onChanged()]),
    (text) => setToast({ bad: true, text }),
    (text) => setToast({ bad: false, text }),
  );

  if (failure instanceof ApiError && failure.status === 404) {
    return (
      <Notice page title="Ce projet est introuvable">
        Il a été supprimé, ou il est privé et tu n'es pas dans son équipe.
      </Notice>
    );
  }
  if (failure) {
    return (
      <Notice page title="Le projet ne s'affiche pas">
        {failure.message}
      </Notice>
    );
  }
  if (!project) return <div aria-busy="true" />;

  const { settings } = project;
  const base = `/projets/${project.id}`;
  const { View, ...shown } = PROJECT_TABS[tab];
  const several = project.services.length > 1;
  const service = project.services.find(({ id: known }) => known === chosen) ?? mainService(project);

  return (
    <DeployingContext value={deploying}>
      {!phone ? <Header project={project} /> : hub && <Hero project={project} />}
      {project.deletedAt !== null ? (
        <Notice title="Ce projet est dans la corbeille">
          <Link className="btn" href="/projets">
            Voir les projets
          </Link>
        </Notice>
      ) : !settings ? (
        tab === "" && (hub || !phone) ? (
          <PublicSheet project={project} />
        ) : (
          <Notice title="Cette page est réservée à l'équipe du projet" />
        )
      ) : (
        <>
          <DeniedBanner project={project} />
          {(tab === "" || tab === "deploiements") && <PushBanner project={project} />}
          {!project.access.edit && (
            <p className="banner flex">
              <Icon name="eye" />
              Tu peux consulter ce projet, sans le modifier.
            </p>
          )}
          {!phone && (
            <Tabs
              label="Sections du projet"
              items={Object.entries(PROJECT_TABS)
                // Un projet d'un seul service se règle sans cet onglet.
                .filter(([key]) => key !== "services" || several || tab === "services")
                .map(([key, entry]) => ({
                  href: key ? `${base}/${key}` : base,
                  label: entry.label,
                  active: key === tab,
                  ...(key === "services" && { count: project.services.length }),
                }))}
            />
          )}
          {several && "byService" in shown && (
            <div className="filters">
              <Select
                label="Service affiché"
                value={service.id}
                options={project.services.map(({ id: known, name }) => [known, name] as const)}
                onChange={setChosen}
              />
            </div>
          )}
          {hub ? (
            <Hub project={project} team={details?.team.length} />
          ) : !details && tab === "equipe" ? (
            <section className="card" aria-busy="true" aria-label="Équipe">
              <Loading />
            </section>
          ) : (
            <View
              key={"byService" in shown ? service.id : tab}
              {...props}
              details={details ?? { project, team: [], activity: [] }}
              settings={settings}
              service={service}
              onService={setChosen}
              busy={busy}
              act={act}
            />
          )}
        </>
      )}
      <DeployConfirm project={project} />
      <Toast message={toast} onClose={() => setToast(null)} />
    </DeployingContext>
  );
}
