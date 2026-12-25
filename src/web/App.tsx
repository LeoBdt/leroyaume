import { useCallback, useEffect, useState } from "react";
import { ActivityPage } from "./ActivityPage";
import { fetchMe, fetchMembers, type Member, type MemberSummary } from "./api";
import { Login } from "./Login";
import { MemberPage } from "./MemberPage";
import { Members } from "./Members";
import { Privacy } from "./Privacy";
import { navigate, usePath } from "./router";
import { Shell } from "./Shell";
import { Notice } from "./ui";

type State =
  | { kind: "loading" }
  | { kind: "anonymous" }
  | { kind: "failed"; message: string }
  | { kind: "ready"; me: Member; members: MemberSummary[] };

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const path = usePath();

  const load = useCallback(async () => {
    try {
      const me = await fetchMe();
      setState(me ? { kind: "ready", me: me.member, members: await fetchMembers() } : { kind: "anonymous" });
    } catch (error) {
      setState({ kind: "failed", message: (error as Error).message });
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (state.kind === "ready" && path === "/") navigate("/membres", true);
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

  const { me, members } = state;
  const shell = { me, memberCount: members.length };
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
        <MemberPage key={member.id} member={member} me={me} onUpdated={replace} />
      </Shell>
    );
  }
  if (path === "/membres" || path === "/") {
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
