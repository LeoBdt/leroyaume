import { type Project, updateProject } from "../api";
import { deploymentOf, isActive } from "../deployment";
import { addressOf, DOMAIN, formatDate, KIND_LABELS, reachedAt } from "../labels";
import { ProviderTag, StatusPill } from "../ProjectCard";
import { usePhone } from "../phone";
import { Link } from "../router";
import { AgentCard, Avatar, CardHead, Code, Empty, Icon, Tag } from "../ui";
import type { Context } from "./context";
import { useDeployingContext, usePower } from "./deploying";
import { LastDeployment } from "./Hosting";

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
    <section className="card" aria-labelledby={`described-${kind}`}>
      <CardHead id={`described-${kind}`} title={title}>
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
  const { subdomain } = project.services.find((service) => service.kind === "site" && service.subdomain) ?? {};
  return (
    <section className="card flush" aria-labelledby="branches-title">
      <CardHead id="branches-title" title="Aperçus de branches">
        <span className="flex">
          <span className="hint">Framework</span>
          <Tag>non déclaré</Tag>
        </span>
      </CardHead>
      {!subdomain ? (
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
            {subdomain}-&lt;branche&gt;.{DOMAIN}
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

function Sheet({ details: { project }, settings, service }: Context) {
  const { history } = useDeployingContext();
  const commit = history?.find((run) => run.commit)?.commit;
  const several = project.services.length > 1;
  const page = `/projets/${project.id}`;
  const address = addressOf(service);
  return (
    <section className="card grow" aria-labelledby="sheet-title">
      <CardHead id="sheet-title" title="Fiche">
        <Link className="btn sm ghost" href={`${page}/reglages`}>
          <Icon name="edit" />
          Modifier
        </Link>
      </CardHead>
      <dl className="kv">
        {several ? (
          <>
            <dt>Services</dt>
            <dd>
              <Link className="link" href={`${page}/services`}>
                {project.services.length}
              </Link>
            </dd>
          </>
        ) : (
          <>
            <dt>Type</dt>
            <dd>{KIND_LABELS[service.kind].name}</dd>
          </>
        )}
        <dt>{service.url && address ? "Adresse réservée" : "Adresse"}</dt>
        <dd>
          {address || service.kind !== "bot" ? (
            <Link className={address ? "link mono" : "link"} href={`${page}/domaines`}>
              {address ?? "À attribuer"}
            </Link>
          ) : (
            "Aucune, pas nécessaire"
          )}
        </dd>
        {service.url && (
          <>
            <dt>En ligne sur</dt>
            <dd className="mono">
              <a className="link" href={`https://${service.url}`} target="_blank" rel="noreferrer">
                {service.url}
              </a>
            </dd>
          </>
        )}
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
            <Avatar id={project.ownerId} name={project.ownerName} size="sm" />
            {project.ownerName}
          </Link>
        </dd>
        <dt>Créé le</dt>
        <dd>{formatDate(project.createdAt)}</dd>
        <dt>Dernier commit</dt>
        <dd className="mono">{commit?.slice(0, 7) ?? "—"}</dd>
        {!several && (
          <>
            <dt>Build</dt>
            <dd className="mono">{service.buildCommand ?? "détecté automatiquement"}</dd>
          </>
        )}
        <dt>Variables</dt>
        <dd>
          <Link className="link" href={`${page}/variables`}>
            Voir
          </Link>
        </dd>
      </dl>
    </section>
  );
}

function ServiceLine({ project, service }: { project: Project; service: Project["services"][number] }) {
  const { launching, start } = useDeployingContext();
  const power = usePower(project, [service]);
  const deployable = project.access.manage && project.host && project.repository && !launching;
  const deploy = `${service.status === null ? "Déployer" : "Redéployer"} ${service.name}`;
  return (
    <li>
      <span className="t">
        <span className="flex wrap">
          <strong>{service.name}</strong>
          <Tag>{KIND_LABELS[service.kind].name}</Tag>
        </span>
        <small>{reachedAt(service) ?? "sans adresse"}</small>
      </span>
      <StatusPill project={{ host: project.host, services: [service] }} />
      <button
        type="button"
        className="btn sm"
        aria-label={deploy}
        title={deploy}
        disabled={!deployable || isActive(service.status)}
        onClick={() => start([service.id])}
      >
        <Icon name="up" />
      </button>
      <button
        type="button"
        className="btn sm"
        aria-label={`${power.label} ${service.name}`}
        title={`${power.label} ${service.name}`}
        disabled={!power.able}
        onClick={power.act}
      >
        <Icon name={power.icon} />
      </button>
    </li>
  );
}

function ServiceList({ details: { project } }: Context) {
  const page = `/projets/${project.id}/services`;
  return (
    <section className="card" aria-labelledby="services-title">
      <CardHead id="services-title" title="Services">
        <Link className="btn sm ghost" href={page}>
          <Icon name="gear" />
          Régler
        </Link>
      </CardHead>
      <ul className="rows">
        {project.services.map((service) => (
          <ServiceLine key={service.id} project={project} service={service} />
        ))}
      </ul>
    </section>
  );
}

function Health({ details: { project }, service }: Context) {
  const several = project.services.length > 1;
  const health = HEALTH[service.kind === "site" && !service.subdomain ? "bot" : service.kind];
  return (
    <section className="card" aria-labelledby="health-title">
      <CardHead id="health-title" title="Santé">
        <span className="flex">
          <Tag>{several ? service.name : service.subdomain ? "test de l'adresse" : "état du processus"}</Tag>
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
  );
}

export function Overview(context: Context) {
  const { project } = context.details;
  const phone = usePhone();
  const several = project.services.length > 1;
  const kinds = new Set(project.services.map(({ kind }) => kind));
  const described = (["api", "bot"] as const)
    .filter((kind) => kinds.has(kind))
    .map((kind) => <Described key={kind} kind={kind} repository={project.repository} />);
  return (
    <div className="cols">
      <div className="col">
        <LastDeployment {...context} />
        {phone && <Sheet {...context} />}
        {several && <ServiceList {...context} />}
        {kinds.has("site") && <Branches {...context} />}
        {described.length > 1 ? <div className="pair">{described}</div> : described}
        {!several && <Health {...context} />}
      </div>
      <div className="col">
        {!phone && <Sheet {...context} />}
        {several && <Health {...context} />}
        {kinds.has("api") && (
          <section className="card" aria-labelledby="used-title">
            <CardHead id="used-title" title="Utilisée par">
              <span className="hint">0 projet</span>
            </CardHead>
            <p className="soft">Aucun projet du Royaume ne déclare utiliser cette API pour le moment.</p>
          </section>
        )}
        <AgentCard>{`Déploie ${project.name} depuis la branche ${context.settings.branch}.`}</AgentCard>
      </div>
    </div>
  );
}
