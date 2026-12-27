import type { Project } from "./api";
import { canStop, deploymentOf, needsDeploy, wholeLabels } from "./deployment";
import { mainService, reachedAt } from "./labels";
import { Popover } from "./Popover";
import { askDeploy } from "./project/deploying";
import { Link, navigate } from "./router";
import { Icon } from "./ui";

/**
 * Le menu « ··· » d'un projet. Dans une liste, il mène partout. Sur la page du projet (`here`), il ne garde que ce qui
 * n'y a pas déjà son bouton ou son onglet.
 */
export function ProjectMenu({ project, here = false }: { project: Project; here?: boolean }) {
  const page = `/projets/${project.id}`;
  const main = mainService(project);
  const address = reachedAt(main);
  const { details, edit, manage, remove } = project.access;
  const { status } = deploymentOf(project);
  const labels = wholeLabels(project);
  const ready = Boolean(project.host && project.repository && manage);
  const off = project.services.every((service) => service.status === "removed");
  const ask = (action: "deploy" | "stop" | "resume") => {
    askDeploy(project.id, action);
    if (!here) navigate(page);
  };

  const copy = address && (
    <button type="button" className="mi" onClick={() => navigator.clipboard.writeText(`https://${address}`)}>
      <Icon name="copy" />
      Copier l'adresse
    </button>
  );
  const deploy = (
    <button type="button" className="mi" disabled={!ready || status === "run"} onClick={() => ask("deploy")}>
      <Icon name="up" />
      {labels.deploy}
    </button>
  );
  const stop = (
    <button
      type="button"
      className="mi"
      disabled={!manage || status === "run" || !project.services.some((service) => canStop(service.status))}
      onClick={() => ask("stop")}
    >
      <Icon name="pause" />
      {labels.stop}
    </button>
  );
  if (here) {
    const redeploy = details && project.host && project.repository && !needsDeploy(project) && deploy;
    // Une API a déjà ce bouton dans son en-tête.
    const copied = main.kind !== "api" && copy;
    // Après un échec, l'en-tête propose de redéployer, mais la version d'avant tourne peut-être encore.
    const halt = manage && status === "bad" && needsDeploy(project) && stop;
    if (!redeploy && !copied && !halt) return null;
    return (
      <Popover label={`Actions sur ${project.name}`} button={<Icon name="more" />}>
        {redeploy}
        {halt}
        {copied}
      </Popover>
    );
  }
  return (
    <Popover label={`Actions sur ${project.name}`} button={<Icon name="more" />}>
      <Link className="mi" href={page}>
        <Icon name="box" />
        Ouvrir le projet
      </Link>
      {details && (
        <Link className="mi" href={`${page}/journaux`}>
          <Icon name="term" />
          Journaux
        </Link>
      )}
      {copy}
      {(edit || remove) && (
        <Link className="mi" href={`${page}/reglages`}>
          <Icon name="gear" />
          Réglages
        </Link>
      )}
      {manage && (
        <>
          <hr />
          {off ? (
            <button type="button" className="mi" disabled={!ready} onClick={() => ask("resume")}>
              <Icon name="play" />
              {labels.resume}
            </button>
          ) : (
            stop
          )}
          {deploy}
        </>
      )}
    </Popover>
  );
}
