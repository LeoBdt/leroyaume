import type { Project } from "./api";
import { deploymentOf } from "./deployment";
import { addressOf, mainService } from "./labels";
import { Popover } from "./Popover";
import { Link } from "./router";
import { Icon } from "./ui";

/** Le menu « ··· » d'un projet, le même en liste et en grille. */
export function ProjectMenu({ project }: { project: Project }) {
  const page = `/projets/${project.id}`;
  const address = addressOf(mainService(project));
  const { edit, manage, remove } = project.access;
  const { provider, status } = deploymentOf(project);
  return (
    <Popover label={`Actions sur ${project.name}`} button={<Icon name="more" />}>
      <Link className="mi" href={page}>
        <Icon name="box" />
        Ouvrir le projet
      </Link>
      {project.access.details && (
        <Link className="mi" href={`${page}/journaux`}>
          <Icon name="term" />
          Journaux
        </Link>
      )}
      {address || !manage ? (
        <button
          type="button"
          className="mi"
          disabled={!address}
          onClick={() => navigator.clipboard.writeText(`https://${address}`)}
        >
          <Icon name="copy" />
          Copier l'adresse
        </button>
      ) : (
        <Link className="mi" href={`${page}/domaines`}>
          <Icon name="globe" />
          Adresse publique
        </Link>
      )}
      <hr />
      <button type="button" className="mi" disabled={!provider || !edit}>
        <Icon name="up" />
        Déployer
      </button>
      <button type="button" className="mi" disabled={status !== "ok" || !edit}>
        <Icon name="pause" />
        Arrêter
      </button>
      {edit || remove ? (
        <Link className="mi" href={`${page}/reglages`}>
          <Icon name="gear" />
          Réglages
        </Link>
      ) : (
        <button type="button" className="mi" disabled>
          <Icon name="gear" />
          Réglages
        </button>
      )}
    </Popover>
  );
}
