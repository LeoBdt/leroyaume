import { useState } from "react";
import { usePhone } from "../phone";
import { CardHead, Empty, Icon, Pill, Search, Segments } from "../ui";
import { type Context, NOUNS } from "./context";

/** Déploiements, journaux et variables : ce qui se lit chez l'hébergeur. */

/** Sans hébergeur, il n'y a rien à lancer. */
export const DeployButton = ({ all = false }: { all?: boolean }) => (
  <button type="button" className="btn gold" disabled>
    <Icon name="up" />
    {all ? "Tout déployer" : "Déployer"}
  </button>
);

export const Deployments = () => (
  <section className="card" aria-label="Déploiements">
    <Empty icon="clock" title="Aucun déploiement">
      Les déploiements apparaîtront ici dès le premier push.
      <DeployButton />
    </Empty>
  </section>
);

export function Logs({ service }: Context) {
  const [source, setSource] = useState<"run" | "build">("run");
  const [level, setLevel] = useState<"all" | "errors">("all");
  const [query, setQuery] = useState("");
  const phone = usePhone();
  const tools = (
    <div className="end-group center">
      <Pill tone="off">Jamais déployé</Pill>
      {source === "run" && (
        <>
          <button type="button" className="btn sm" disabled>
            <Icon name="pause" />
            Pause
          </button>
          <button type="button" className="btn sm" disabled>
            Effacer l'affichage
          </button>
        </>
      )}
      <button type="button" className="btn sm" disabled>
        Télécharger
      </button>
    </div>
  );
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
      <section className="card" aria-label="Journal">
        <Empty icon="term" title="Aucune ligne à afficher">
          {NOUNS[service.kind].The} n'a jamais été {service.kind === "api" ? "déployée" : "déployé"}.
        </Empty>
      </section>
      {/* Sur téléphone, les lignes passent avant les outils. */}
      {phone && tools}
      <p className="hint below">
        0 ligne · {source === "build" ? "journal de build du dernier déploiement" : "journal d'exécution"}. Les agents
        lisent les mêmes lignes avec <span className="mono">deploy.logs</span>.
      </p>
    </>
  );
}

export const Variables = () => (
  <>
    <section className="card flush" aria-labelledby="variables-title">
      <CardHead id="variables-title" title="Variables d'environnement" />
      <Empty icon="key" title="Aucune variable">
        Clés d'API, adresses de base de données, réglages : tout ce que le projet lit au démarrage.
      </Empty>
    </section>
    <p className="hint below">Le site montre les noms, jamais les valeurs. Elles se règlent chez l'hébergeur.</p>
  </>
);
