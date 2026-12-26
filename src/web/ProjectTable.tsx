import type { MouseEvent, ReactNode } from "react";
import type { Project } from "./api";
import { deploymentOf } from "./deployment";
import { addressOf, KIND_LABELS, mainService } from "./labels";
import { KindTags, PrivateMark, ProviderTag, StatusDot, StatusPill } from "./ProjectCard";
import { ProjectMenu } from "./ProjectMenu";
import { Link, navigate } from "./router";
import { TrashActions, TrashDelay } from "./Trash";
import { Avatar, ProjectIcon } from "./ui";

const NONE = <span className="soft">—</span>;

/** Raccourci à la souris : toute la ligne ouvre le projet. Au clavier, c'est le lien du nom qui sert. */
const openRow = (event: MouseEvent, id: string) => {
  if (!(event.target as Element).closest("a, button, dialog, [popover]")) navigate(`/projets/${id}`);
};

export function ProjectTable({ projects, onChanged }: { projects: Project[]; onChanged: () => Promise<void> }) {
  return (
    <section className="card flush projects" aria-label="Liste des projets">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Projet</th>
              <th>Type</th>
              <th>Adresse</th>
              <th>Hébergeur</th>
              <th>Responsable</th>
              <th>Dernier déploiement</th>
              <th>État</th>
              <th className="end">Actions</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((project) => {
              const { provider } = deploymentOf(project);
              const address = addressOf(mainService(project));
              const trashed = project.deletedAt !== null;
              return (
                <tr
                  key={project.id}
                  className={trashed ? undefined : "click"}
                  onClick={trashed ? undefined : (event) => openRow(event, project.id)}
                >
                  <td>
                    <div className="cell">
                      <ProjectIcon id={project.id} name={project.name} icon={project.icon} />
                      <div className="t">
                        <span className="name">
                          {trashed ? (
                            <strong className="trunc">{project.name}</strong>
                          ) : (
                            <Link className="trunc" href={`/projets/${project.id}`}>
                              {project.name}
                            </Link>
                          )}
                          {project.private && <PrivateMark />}
                        </span>
                        <small className="trunc">{project.description || "Pas encore de description."}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="flex">
                      <KindTags project={project} />
                    </span>
                  </td>
                  <td className="mono">{address ? <span className="trunc">{address}</span> : NONE}</td>
                  <td>{provider ? <ProviderTag provider={provider} /> : NONE}</td>
                  <td>
                    <div className="cell nowrap">
                      <Avatar id={project.ownerId} name={project.ownerName} />
                      {project.ownerName}
                    </div>
                  </td>
                  <td className="soft nowrap">{trashed ? <TrashDelay project={project} /> : NONE}</td>
                  <td>
                    <StatusPill project={project} />
                  </td>
                  <td className="end">
                    {trashed ? (
                      <TrashActions project={project} onChanged={onChanged} />
                    ) : (
                      <ProjectMenu project={project} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** La même liste sur téléphone : le projet, son adresse et son état. Le reste est sur sa page. */
export function ProjectList({ projects, onChanged }: { projects: Project[]; onChanged: () => Promise<void> }) {
  return (
    <ul className="plist" aria-label="Liste des projets">
      {projects.map((project) => {
        const main = mainService(project);
        const named = (line: ReactNode) => (
          <>
            <ProjectIcon id={project.id} name={project.name} icon={project.icon} />
            <span className="t">
              <span className="name">
                <strong className="trunc">{project.name}</strong>
                {project.private && <PrivateMark />}
              </span>
              <small className="trunc">{line}</small>
            </span>
          </>
        );
        return project.deletedAt === null ? (
          <li key={project.id}>
            <Link className="prow" href={`/projets/${project.id}`}>
              {named(addressOf(main) ?? `${KIND_LABELS[main.kind].name}, sans adresse`)}
              <StatusDot project={project} />
            </Link>
          </li>
        ) : (
          <li key={project.id} className="prow wrap">
            {named(<TrashDelay project={project} />)}
            <TrashActions project={project} onChanged={onChanged} />
          </li>
        );
      })}
    </ul>
  );
}
