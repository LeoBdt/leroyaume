import { useEffect, useState } from "react";
import type { Health } from "../core/health";

type State = { kind: "loading" } | { kind: "ready"; health: Health } | { kind: "unreachable" };

/** Page du socle : prouve que l'interface, le Worker et la base se parlent. L'interface de la maquette arrive à l'étape 3. */
export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", { signal: controller.signal })
      .then((response) => response.json() as Promise<Health>)
      .then((health) => setState({ kind: "ready", health }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "unreachable" });
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="socle">
      <h1>Le Royaume</h1>
      <p className="lead">Le socle est en place. L'interface arrive.</p>
      <dl className="card" aria-live="polite">
        <div>
          <dt>Site</dt>
          <dd>{state.kind === "loading" ? "Vérification…" : state.kind === "ready" ? "En ligne" : "Injoignable"}</dd>
        </div>
        <div>
          <dt>Base de données</dt>
          <dd>
            {state.kind !== "ready"
              ? "—"
              : state.health.ok
                ? `Connectée, ${state.health.migrations} migration${state.health.migrations === 1 ? "" : "s"}`
                : "Ne répond pas"}
          </dd>
        </div>
        <div>
          <dt>Environnement</dt>
          <dd>{state.kind === "ready" ? state.health.environment : "—"}</dd>
        </div>
      </dl>
    </main>
  );
}
