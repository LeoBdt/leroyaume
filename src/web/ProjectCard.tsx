import type { ReactNode } from "react";
import type { Project } from "./api";
import { deploymentOf, PROVIDERS, type Provider, STATUSES } from "./deployment";
import { addressOf, formatAgo, KIND_LABELS, mainService } from "./labels";
import { Link } from "./router";
import { Avatar, Dot, Icon, Pill, ProjectIcon, Tag } from "./ui";

export const PrivateTag = () => (
  <span className="tag flex">
    <Icon name="lock" />
    Privé
  </span>
);

/** Le cadenas à côté du nom, là où la place manque. */
export const PrivateMark = () => (
  <span className="mark" role="img" aria-label="Privé" title="Privé">
    <Icon name="lock" />
  </span>
);

export const ProviderTag = ({ provider }: { provider: Provider | null }) => (
  <span className="tag flex">
    {provider && <i className={provider} aria-hidden="true" />}
    {provider ? PROVIDERS[provider] : "Sans hébergeur"}
  </span>
);

/** Les types de services du projet, chacun une seule fois. */
export const KindTags = ({ project }: { project: Pick<Project, "services"> }) =>
  [...new Set(project.services.map(({ kind }) => kind))].map((kind) => <Tag key={kind}>{KIND_LABELS[kind].name}</Tag>);

export function StatusPill({ project }: { project: Pick<Project, "host"> }) {
  const { status } = deploymentOf(project);
  return <Pill tone={status === "never" ? "off" : status}>{STATUSES[status].name}</Pill>;
}

export function StatusDot({ project }: { project: Pick<Project, "host"> }) {
  const { status } = deploymentOf(project);
  return <Dot tone={status === "never" ? "off" : status} label={STATUSES[status].name} />;
}

type Shown = Pick<
  Project,
  "id" | "name" | "description" | "services" | "private" | "ownerId" | "ownerName" | "icon" | "host"
>;

/** Une fiche dans la grille. Sans date, elle sert d'aperçu pendant la création. */
export function ProjectCard({
  project,
  updatedAt,
  menu,
  foot,
}: {
  project: Shown;
  updatedAt?: number | undefined;
  menu?: ReactNode;
  foot?: ReactNode;
}) {
  const linked = updatedAt !== undefined && !foot;
  return (
    <article className="card project">
      <div className="cell">
        <ProjectIcon id={project.id} name={project.name} icon={project.icon} />
        <div className="t">
          <h2 className="name">
            {linked ? (
              <Link className="trunc" href={`/projets/${project.id}`}>
                {project.name}
              </Link>
            ) : (
              <span className="trunc">{project.name}</span>
            )}
            {project.private && <PrivateMark />}
          </h2>
          <span className="mono soft trunc">{addressOf(mainService(project)) ?? "sans adresse publique"}</span>
        </div>
        {menu}
      </div>
      <p className="desc">{project.description || "Pas encore de description."}</p>
      <div className="between wrap">
        <StatusPill project={project} />
        <span className="tags">
          <KindTags project={project} />
          <ProviderTag provider={deploymentOf(project).provider} />
        </span>
      </div>
      <div className="foot">
        {foot ?? (
          <>
            <span className="flex">
              <Avatar id={project.ownerId} name={project.ownerName} />
              {project.ownerName}
            </span>
            {updatedAt !== undefined && <span>{formatAgo(updatedAt)}</span>}
          </>
        )}
      </div>
    </article>
  );
}
