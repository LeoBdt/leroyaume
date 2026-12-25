import { useCallback, useEffect, useState } from "react";
import { ApiError, fetchProject, type Member, type MemberSummary, type Project, type ProjectDetails } from "./api";
import { deploymentOf } from "./deployment";
import { addressOf, formatDate, KIND_LABELS } from "./labels";
import { PrivateTag, ProviderTag, StatusPill } from "./ProjectCard";
import { ProjectMenu } from "./ProjectMenu";
import type { Context } from "./project/context";
import { Domains } from "./project/Domains";
import { DeployButton, Deployments, Logs, Variables } from "./project/Hosting";
import { Overview } from "./project/Overview";
import { Settings } from "./project/Settings";
import { Team } from "./project/Team";
import { Link } from "./router";
import { Avatar, CardHead, CopyButton, Icon, Notice, ProjectIcon, Tabs, Tag } from "./ui";

export const PROJECT_TABS = {
  "": { label: "Aperçu", View: Overview },
  deploiements: { label: "Déploiements", View: Deployments, count: 0 },
  journaux: { label: "Journaux", View: Logs },
  variables: { label: "Variables", View: Variables, count: 0 },
  domaines: { label: "Domaines", View: Domains },
  equipe: { label: "Équipe", View: Team },
  reglages: { label: "Réglages", View: Settings },
} as const;
export type ProjectTab = keyof typeof PROJECT_TABS;
export const isProjectTab = (value: string): value is ProjectTab => Object.hasOwn(PROJECT_TABS, value);

const TOAST_MS = 4000;

function Header({ project }: { project: Project }) {
  const address = addressOf(project);
  return (
    <header className="head">
      <ProjectIcon id={project.id} name={project.name} large />
      <div className="ident">
        <div className="flex wrap">
          <h1>{project.name}</h1>
          <StatusPill project={project} />
          <Tag>{KIND_LABELS[project.kind].name}</Tag>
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
          {project.kind === "site" && address && (
            <button type="button" className="btn" disabled>
              <Icon name="ext" />
              Voir le site
            </button>
          )}
          {project.kind === "api" && address && <CopyButton text={`https://${address}`} label="Copier l'adresse" />}
          {project.access.details && <DeployButton />}
          <ProjectMenu project={project} />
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
      <dd>{KIND_LABELS[project.kind].name}</dd>
      <dt>Adresse</dt>
      <dd className="mono">{addressOf(project) ?? "—"}</dd>
      <dt>Responsable</dt>
      <dd>
        <Link className="flex" href={`/membres/${project.ownerId}`}>
          <Avatar name={project.ownerName} size="sm" />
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
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  onChanged: () => Promise<void>;
}) {
  const { id, tab, onChanged } = props;
  const [details, setDetails] = useState<ProjectDetails | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ bad: boolean; text: string } | null>(null);

  const load = useCallback(() => fetchProject(id).then(setDetails), [id]);
  useEffect(() => {
    load().catch(setFailure);
  }, [load]);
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
      await action();
      if (done) setToast({ bad: false, text: done });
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
  if (!details) return <div aria-busy="true" />;

  const { project } = details;
  const { settings } = project;
  const base = `/projets/${project.id}`;
  const { View } = PROJECT_TABS[tab];

  return (
    <>
      <Header project={project} />
      {project.deletedAt !== null ? (
        <Notice title="Ce projet est dans la corbeille">
          <Link className="btn" href="/projets">
            Voir les projets
          </Link>
        </Notice>
      ) : !settings ? (
        tab === "" ? (
          <PublicSheet project={project} />
        ) : (
          <Notice title="Cette page est réservée à l'équipe du projet" />
        )
      ) : (
        <>
          {!project.access.edit && (
            <p className="banner flex">
              <Icon name="eye" />
              Tu peux consulter ce projet, sans le modifier.
            </p>
          )}
          <Tabs
            label="Sections du projet"
            items={Object.entries(PROJECT_TABS).map(([key, entry]) => ({
              href: key ? `${base}/${key}` : base,
              label: entry.label,
              active: key === tab,
              ...("count" in entry && { count: entry.count }),
            }))}
          />
          <View {...props} details={details} settings={settings} busy={busy} act={act} />
        </>
      )}
      <div aria-live="polite">
        {toast && (
          <div className={toast.bad ? "toast bad" : "toast"} role={toast.bad ? "alert" : undefined}>
            {toast.text}
            {toast.bad && (
              <button type="button" aria-label="Fermer" onClick={() => setToast(null)}>
                ✕
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
