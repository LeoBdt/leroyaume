import { useCallback, useEffect, useState } from "react";
import { ActivityPage, readActivity } from "./ActivityPage";
import {
  fetchGithub,
  fetchMe,
  fetchMembers,
  fetchProjects,
  KEYS,
  type Member,
  type MemberSummary,
  type Project,
} from "./api";
import { arrive } from "./cache";
import { Integrations } from "./HostAccounts";
import { Login } from "./Login";
import { Me } from "./Me";
import { MemberPage } from "./MemberPage";
import { Members } from "./Members";
import { NewProject } from "./NewProject";
import { Privacy } from "./Privacy";
import { isProjectTab, OVERVIEW, PROJECT_TABS, ProjectPage } from "./ProjectPage";
import { Projects } from "./Projects";
import { usePhone } from "./phone";
import { navigate, usePath } from "./router";
import { Shell } from "./Shell";
import { Faces, Notice } from "./ui";

type State =
  | { kind: "loading" }
  | { kind: "anonymous" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; me: Member; members: MemberSummary[]; projects: Project[] };

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const path = usePath();

  const load = useCallback(async () => {
    try {
      // Tout part en même temps. Sans session, les deux listes sont refusées et leur réponse ne compte pas.
      const lists = Promise.all([fetchMembers(), fetchProjects()]);
      lists.catch(() => {});
      const me = await fetchMe();
      if (!me) return setState({ kind: "anonymous" });
      const [members, projects] = await lists;
      setState({ kind: "ready", me: me.member, members, projects });
      // Lus d'avance : ces écrans s'ouvrent sans attendre.
      const { permissions } = me.member;
      if (permissions.includes("projects.create")) arrive(KEYS.github, fetchGithub).catch(() => {});
      if (permissions.includes("activity.view")) readActivity("").catch(() => {});
    } catch (error) {
      setState({ kind: "failed", message: (error as Error).message });
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const reloadProjects = useCallback(async () => {
    const projects = await fetchProjects();
    setState((current) => (current.kind === "ready" ? { ...current, projects } : current));
  }, []);
  useEffect(() => {
    if (state.kind === "ready" && path === "/") navigate("/projets", true);
  }, [state.kind, path]);

  if (path === "/confidentialite") return <Privacy />;
  if (state.kind === "loading") return <main className="splash" aria-busy="true" aria-label="Chargement" />;
  if (state.kind === "anonymous") return <Login />;
  if (state.kind === "failed") {
    return (
      <main className="splash">
        <Notice page title="Le site ne répond pas">
          {state.message}
          <button type="button" className="btn" onClick={load}>
            Réessayer
          </button>
        </Notice>
      </main>
    );
  }

  return (
    <Faces value={new Map(state.members.flatMap(({ id, avatar }) => (avatar ? [[id, avatar] as const] : [])))}>
      <Pages
        {...state}
        path={path}
        onProjects={reloadProjects}
        onMember={(updated) =>
          setState({ ...state, members: state.members.map((other) => (other.id === updated.id ? updated : other)) })
        }
      />
    </Faces>
  );
}

function Pages(props: {
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  path: string;
  onProjects: () => Promise<void>;
  onMember: (updated: MemberSummary) => void;
}) {
  const { me, members, projects, path, onProjects } = props;
  const phone = usePhone();
  const shell = { me, members, projects };
  // « Moi » n'existe que sur téléphone : ailleurs, ses actions sont dans le menu du compte.
  useEffect(() => {
    if (path === "/moi" && !phone) navigate(`/membres/${me.id}`, true);
  }, [path, phone, me.id]);
  const id = path.match(/^\/membres\/(\d+)$/)?.[1];
  const member = members.find((candidate) => candidate.id === id);

  if (member) {
    return (
      <Shell
        {...shell}
        section="membres"
        crumbs={[{ label: "Membres", href: "/membres" }, { label: member.displayName }]}
        bare
      >
        <MemberPage key={member.id} member={member} me={me} projects={projects} onUpdated={props.onMember} />
      </Shell>
    );
  }
  if (path === "/projets" || path === "/") {
    return (
      <Shell {...shell} section="projets" crumbs={[{ label: "Projets" }]}>
        <Projects projects={projects} me={me} onChanged={onProjects} />
      </Shell>
    );
  }
  if (path === "/projets/nouveau" && me.permissions.includes("projects.create")) {
    return (
      <Shell
        {...shell}
        section="projets"
        crumbs={[{ label: "Projets", href: "/projets" }, { label: "Nouveau projet" }]}
      >
        <NewProject projects={projects} me={me} onChanged={onProjects} />
      </Shell>
    );
  }
  const [, projectId, asked = ""] = path.match(/^\/projets\/([0-9a-f]{16})(?:\/([a-z]+))?$/) ?? [];
  // Sur téléphone, l'adresse du projet montre la liste de ses pages, et l'aperçu a la sienne.
  const tab = asked === OVERVIEW ? "" : asked;
  if (projectId && isProjectTab(tab)) {
    const name = projects.find((project) => project.id === projectId)?.name ?? "Projet";
    const hub = phone && asked === "";
    const page = tab || (phone && !hub) ? PROJECT_TABS[tab].label : null;
    return (
      <Shell
        {...shell}
        section="projets"
        crumbs={[
          { label: "Projets", href: "/projets" },
          page ? { label: name, href: `/projets/${projectId}` } : { label: name },
          ...(page ? [{ label: page }] : []),
        ]}
        bare={hub}
      >
        <ProjectPage
          key={projectId}
          id={projectId}
          tab={tab}
          hub={hub}
          me={me}
          members={members}
          projects={projects}
          onChanged={onProjects}
        />
      </Shell>
    );
  }
  if (path === "/membres") {
    return (
      <Shell {...shell} section="membres" crumbs={[{ label: "Membres" }]}>
        <Members members={members} projects={projects} meId={me.id} />
      </Shell>
    );
  }
  if (path === "/journal" && me.permissions.includes("activity.view")) {
    return (
      <Shell {...shell} section="journal" crumbs={[{ label: "Journal" }]}>
        <ActivityPage members={members} />
      </Shell>
    );
  }
  if (path === "/integrations" && me.permissions.includes("settings.manage")) {
    // Sur téléphone, on y vient depuis « Moi » : la flèche y ramène.
    const crumbs = [...(phone ? [{ label: "Moi", href: "/moi" }] : []), { label: "Intégrations" }];
    return (
      <Shell {...shell} section="integrations" crumbs={crumbs}>
        <Integrations />
      </Shell>
    );
  }
  if (path === "/moi" && phone) {
    return (
      <Shell {...shell} section="moi" crumbs={[{ label: "Moi" }]}>
        <Me me={me} />
      </Shell>
    );
  }
  return (
    <Shell {...shell} section={null} crumbs={[{ label: "Page introuvable" }]}>
      <Notice page title="Cette page n'existe pas">
        Vérifie l'adresse, ou choisis une page dans le menu.
      </Notice>
    </Shell>
  );
}
