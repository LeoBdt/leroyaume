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
import { Login } from "./Login";
import { MemberPage } from "./MemberPage";
import { Members } from "./Members";
import { NewProject } from "./NewProject";
import { Privacy } from "./Privacy";
import { isProjectTab, PROJECT_TABS, ProjectPage } from "./ProjectPage";
import { Projects } from "./Projects";
import { navigate, usePath } from "./router";
import { Shell } from "./Shell";
import { Notice } from "./ui";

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

  const { me, members, projects } = state;
  const shell = { me, members, projects };
  const id = path.match(/^\/membres\/(\d+)$/)?.[1];
  const member = members.find((candidate) => candidate.id === id);

  if (member) {
    const replace = (updated: MemberSummary) =>
      setState({ ...state, members: members.map((other) => (other.id === updated.id ? updated : other)) });
    return (
      <Shell
        {...shell}
        section="membres"
        crumbs={[{ label: "Membres", href: "/membres" }, { label: member.displayName }]}
      >
        <MemberPage key={member.id} member={member} me={me} projects={projects} onUpdated={replace} />
      </Shell>
    );
  }
  if (path === "/projets" || path === "/") {
    return (
      <Shell {...shell} section="projets" crumbs={[{ label: "Projets" }]}>
        <Projects projects={projects} me={me} onChanged={reloadProjects} />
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
        <NewProject projects={projects} me={me} onChanged={reloadProjects} />
      </Shell>
    );
  }
  const [, projectId, tab = ""] = path.match(/^\/projets\/([0-9a-f]{16})(?:\/([a-z]+))?$/) ?? [];
  if (projectId && isProjectTab(tab)) {
    const name = projects.find((project) => project.id === projectId)?.name ?? "Projet";
    const page = tab ? PROJECT_TABS[tab].label : null;
    return (
      <Shell
        {...shell}
        section="projets"
        crumbs={[
          { label: "Projets", href: "/projets" },
          page ? { label: name, href: `/projets/${projectId}` } : { label: name },
          ...(page ? [{ label: page }] : []),
        ]}
      >
        <ProjectPage
          key={projectId}
          id={projectId}
          tab={tab}
          me={me}
          members={members}
          projects={projects}
          onChanged={reloadProjects}
        />
      </Shell>
    );
  }
  if (path === "/membres") {
    return (
      <Shell {...shell} section="membres" crumbs={[{ label: "Membres" }]}>
        <Members members={members} meId={me.id} />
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
  return (
    <Shell {...shell} section={null} crumbs={[{ label: "Page introuvable" }]}>
      <Notice page title="Cette page n'existe pas">
        Vérifie l'adresse, ou choisis une page dans le menu.
      </Notice>
    </Shell>
  );
}
