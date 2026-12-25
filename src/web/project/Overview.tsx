import { updateProject } from "../api";
import { deploymentOf } from "../deployment";
import { addressOf, DOMAIN, formatDate, KIND_LABELS } from "../labels";
import { ProviderTag } from "../ProjectCard";
import { Link } from "../router";
import { Avatar, CardHead, Code, Empty, Icon, Tag } from "../ui";
import { type Context, NOUNS } from "./context";
import { DeployButton } from "./Hosting";

const DAYS = Array.from({ length: 30 }, (_, day) => `jour-${day + 1}`);

/** Description à ajouter au dépôt, montrée quand royaume.toml ne dit rien. */
const TOML = {
  api: {
    title: "Points d'accès",
    missing: "Ce dépôt ne décrit pas encore son API.",
    example:
      '[api]\nsante = "/sante"\n\n[[api.acces]]\nmethode = "GET"\nchemin = "/classement"\ndescription = "Classement de la semaine"',
  },
  bot: {
    title: "Bot Discord",
    missing: "Ce dépôt ne décrit pas encore son bot.",
    example: '[bot]\nnom = "MonBot"\n\n[[bot.commandes]]\nnom = "/ping"\ndescription = "Vérifie que le bot répond"',
  },
};

const HEALTH = {
  site: {
    measures: ["Disponibilité", "Temps de réponse médian", "Déploiements au total"],
    legend: "Vert : sans incident. Or : ralentissements. Rouge : panne ou build en échec.",
  },
  api: {
    measures: ["Latence médiane", "Latence au 95e centile", "Taux d'erreurs"],
    legend: "Vert : sans incident. Or : latence élevée. Rouge : erreurs en série ou build en échec.",
  },
  bot: {
    measures: ["En marche depuis", "Redémarrages sur 30 jours", "Mémoire utilisée"],
    legend: "Vert : en marche toute la journée. Or : redémarrage. Rouge : arrêt inattendu ou build en échec.",
  },
};

function Described({ kind, repository }: { kind: "api" | "bot"; repository: string | null | undefined }) {
  const { title, missing, example } = TOML[kind];
  return (
    <section className="card" aria-labelledby="described-title">
      <CardHead id="described-title" title={title}>
        <span className="hint">non décrit</span>
      </CardHead>
      <p className="soft para">
        {missing} Ajoute ce bloc au fichier <span className="mono">royaume.toml</span> à la racine{" "}
        {repository ? <span className="mono">de {repository}</span> : "du dépôt"} : il sera lu au prochain déploiement.
      </p>
      <Code>{example}</Code>
    </section>
  );
}

function Branches({ details: { project }, settings, busy, act }: Context) {
  return (
    <section className="card flush" aria-labelledby="branches-title">
      <CardHead id="branches-title" title="Aperçus de branches">
        <span className="flex">
          <span className="hint">Framework</span>
          <Tag>non déclaré</Tag>
        </span>
      </CardHead>
      {!project.subdomain ? (
        <Empty icon="globe" title="Pas d'adresse publique">
          Les aperçus de branches dérivent de l'adresse du site.
          <Link className="btn" href={`/projets/${project.id}/domaines`}>
            Ouvrir Domaines
          </Link>
        </Empty>
      ) : settings.previews ? (
        <Empty icon="git" title="Aucune branche en cours">
          Pousse une branche autre que {settings.branch} : elle sera en ligne sur{" "}
          <span className="mono">
            {project.subdomain}-&lt;branche&gt;.{DOMAIN}
          </span>
          .
        </Empty>
      ) : (
        <Empty icon="git" title="Aperçus désactivés">
          Une fois activés, chaque branche poussée reçoit sa propre adresse temporaire.
          <button
            type="button"
            className="btn"
            disabled={busy || !project.access.manage}
            onClick={() => act(() => updateProject(project.id, { previews: true }), "Aperçus de branches activés")}
          >
            Activer les aperçus
          </button>
        </Empty>
      )}
    </section>
  );
}

function Sheet({ details: { project }, settings }: Context) {
  const page = `/projets/${project.id}`;
  const address = addressOf(project);
  return (
    <section className="card grow" aria-labelledby="sheet-title">
      <CardHead id="sheet-title" title="Fiche">
        <Link className="btn sm ghost" href={`${page}/reglages`}>
          <Icon name="edit" />
          Modifier
        </Link>
      </CardHead>
      <dl className="kv">
        <dt>Type</dt>
        <dd>{KIND_LABELS[project.kind].name}</dd>
        <dt>Fonctionnement</dt>
        <dd>{settings.alwaysOn ? "Tourne en continu" : "Démarre à la demande"}</dd>
        <dt>Adresse</dt>
        <dd>
          {address || project.kind !== "bot" ? (
            <Link className={address ? "link mono" : "link"} href={`${page}/domaines`}>
              {address ?? "À attribuer"}
            </Link>
          ) : (
            "Aucune, pas nécessaire"
          )}
        </dd>
        <dt>Hébergeur</dt>
        <dd>
          <ProviderTag provider={deploymentOf(project).provider} />
        </dd>
        <dt>Dépôt</dt>
        <dd className="mono">
          {project.repository ? (
            <a href={`https://github.com/${project.repository}`} target="_blank" rel="noreferrer">
              {project.repository}
            </a>
          ) : (
            "—"
          )}
        </dd>
        <dt>Branche</dt>
        <dd className="mono">{settings.branch}</dd>
        <dt>Responsable</dt>
        <dd>
          <Link className="flex" href={`/membres/${project.ownerId}`}>
            <Avatar name={project.ownerName} size="sm" />
            {project.ownerName}
          </Link>
        </dd>
        <dt>Créé le</dt>
        <dd>{formatDate(project.createdAt)}</dd>
        <dt>Dernier commit</dt>
        <dd className="mono">—</dd>
        <dt>Push sur {settings.branch}</dt>
        <dd>{settings.autoDeploy ? "Déploie automatiquement" : "Déploiement manuel"}</dd>
        <dt>Build</dt>
        <dd className="mono">{settings.buildCommand ?? "détecté automatiquement"}</dd>
        <dt>Variables</dt>
        <dd>
          <Link className="link" href={`${page}/variables`}>
            Aucune
          </Link>
        </dd>
      </dl>
    </section>
  );
}

export function Overview(context: Context) {
  const { project } = context.details;
  const health = HEALTH[project.kind === "site" && !project.subdomain ? "bot" : project.kind];
  return (
    <div className="cols">
      <div className="col">
        <section className="card" aria-label="Dernier déploiement">
          <Empty icon="up" title="Jamais déployé">
            Lance le premier déploiement pour mettre {NOUNS[project.kind].the} en ligne.
            <DeployButton />
          </Empty>
        </section>
        {project.kind === "site" ? (
          <Branches {...context} />
        ) : (
          <Described kind={project.kind} repository={project.repository} />
        )}
        <section className="card" aria-labelledby="health-title">
          <CardHead id="health-title" title="Santé">
            <span className="flex">
              <Tag>{project.subdomain ? "test de l'adresse" : "état du processus"}</Tag>
              <span className="hint">30 derniers jours</span>
            </span>
          </CardHead>
          <div className="measures">
            {health.measures.map((measure) => (
              <div key={measure}>
                <strong>—</strong>
                <span className="hint">{measure}</span>
              </div>
            ))}
          </div>
          <div className="days" role="img" aria-label="Aucune mesure sur les 30 derniers jours">
            {DAYS.map((day) => (
              <i key={day} />
            ))}
          </div>
          <p className="hint">Un carré par jour. {health.legend}</p>
        </section>
      </div>
      <div className="col">
        <Sheet {...context} />
        {project.kind === "api" && (
          <section className="card" aria-labelledby="used-title">
            <CardHead id="used-title" title="Utilisée par">
              <span className="hint">0 projet</span>
            </CardHead>
            <p className="soft">Aucun projet du Royaume ne déclare utiliser cette API pour le moment.</p>
          </section>
        )}
        <section className="card gold" aria-labelledby="agents-title">
          <CardHead id="agents-title" title="Pour les agents">
            <button type="button" className="btn sm" disabled>
              Tous les outils
            </button>
          </CardHead>
          <p className="hint para">Le bouton Déployer et cet outil MCP font exactement la même chose.</p>
          <Code>{`deploy.create { "projet": "${project.id}", "branche": "${context.settings.branch}" }`}</Code>
        </section>
      </div>
    </div>
  );
}
