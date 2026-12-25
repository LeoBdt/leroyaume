import type { ReactNode } from "react";
import type { Project } from "./api";
import { addressOf, formatAgo, KIND_LABELS } from "./labels";
import { Link } from "./router";
import { Avatar, Icon, ProjectIcon, Tag } from "./ui";

export const PrivateTag = () => (
  <span className="tag flex">
    <Icon name="lock" />
    Privé
  </span>
);

type Shown = Pick<Project, "id" | "name" | "description" | "kind" | "subdomain" | "private" | "ownerName">;

/** Une fiche dans la liste. Sans lien, elle sert d'aperçu pendant la création. */
export function ProjectCard({
  project,
  updatedAt,
  foot,
}: {
  project: Shown;
  updatedAt?: number | undefined;
  foot?: ReactNode;
}) {
  const linked = updatedAt !== undefined && !foot;
  return (
    <article className="card project">
      <div className="cell">
        <ProjectIcon id={project.id} name={project.name} />
        <div>
          <h2 className="trunc">
            {linked ? <Link href={`/projets/${project.id}`}>{project.name}</Link> : project.name}
          </h2>
          <span className="mono soft trunc">{addressOf(project) ?? "sans adresse"}</span>
        </div>
      </div>
      <p className="desc">{project.description || "Pas encore de description."}</p>
      <div className="flex">
        <Tag>{KIND_LABELS[project.kind].name}</Tag>
        {project.private && <PrivateTag />}
      </div>
      <div className="foot">
        {foot ?? (
          <>
            <span className="flex">
              <Avatar name={project.ownerName} />
              {project.ownerName}
            </span>
            {updatedAt !== undefined && <span>{formatAgo(updatedAt)}</span>}
          </>
        )}
      </div>
    </article>
  );
}
