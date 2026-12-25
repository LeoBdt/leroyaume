import { useState } from "react";
import { KINDS, type Kind, TRASH_DAYS } from "../core/project-rules";
import { type Member, type Project, purgeProject, restoreProject } from "./api";
import { addressOf, KIND_LABELS } from "./labels";
import { ProjectCard } from "./ProjectCard";
import { Link } from "./router";
import { normalize } from "./search";
import { Confirm, Field, Icon, PageHead } from "./ui";

type View = "tous" | "miens" | "corbeille";

const daysLeft = (project: Project) =>
  Math.max(1, Math.ceil(((project.deletedAt ?? 0) - Date.now()) / 86_400_000 + TRASH_DAYS));

const NewButton = () => (
  <Link className="btn pri" href="/projets/nouveau">
    <Icon name="plus" />
    Nouveau projet
  </Link>
);

function Trashed({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [purging, setPurging] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: () => Promise<unknown>) => {
    setPurging(false);
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  const days = daysLeft(project);

  return (
    <>
      <ProjectCard
        project={project}
        foot={
          <>
            <span role={error ? "alert" : undefined}>{error ?? `Effacé dans ${days} jour${days > 1 ? "s" : ""}`}</span>
            <span className="flex">
              <button type="button" className="btn danger" disabled={busy} onClick={() => setPurging(true)}>
                Effacer
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => act(() => restoreProject(project.id))}
              >
                Restaurer
              </button>
            </span>
          </>
        }
      />
      {purging && (
        <Confirm
          title={`Effacer ${project.name} pour de bon ?`}
          action="Effacer pour de bon"
          danger
          disabled={typed !== project.name}
          onConfirm={() => act(() => purgeProject(project.id, typed))}
          onClose={() => {
            setPurging(false);
            setTyped("");
          }}
        >
          <p>
            Sa fiche et son équipe disparaissent, et son adresse redevient libre. Personne ne pourra revenir en arrière.
          </p>
          <Field label={`Écris « ${project.name} » pour confirmer`}>
            {(field) => (
              <input
                {...field}
                className="inp"
                value={typed}
                autoComplete="off"
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
        </Confirm>
      )}
    </>
  );
}

export function Projects({
  projects,
  me,
  onChanged,
}: {
  projects: Project[];
  me: Member;
  onChanged: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind | "tous">("tous");
  const [wantedView, setView] = useState<View>("tous");

  const live = projects.filter((project) => project.deletedAt === null);
  const trash = projects.filter((project) => project.deletedAt !== null);
  // La corbeille vidée, son bouton disparaît : on revient à la liste.
  const view = wantedView === "corbeille" && trash.length === 0 ? "tous" : wantedView;
  const views: [View, string][] = [
    ["tous", "Tous"],
    ["miens", "Les miens"],
    ...(trash.length > 0 ? ([["corbeille", `Corbeille (${trash.length})`]] as [View, string][]) : []),
  ];

  const wanted = normalize(query);
  const shown = (view === "corbeille" ? trash : live).filter(
    (project) =>
      (view !== "miens" || project.role !== null) &&
      (kind === "tous" || project.kind === kind) &&
      normalize(
        `${project.name} ${project.description} ${addressOf(project) ?? ""} ${project.ownerName} ${project.repository ?? ""}`,
      ).includes(wanted),
  );
  const canCreate = me.permissions.includes("projects.create");
  const plural = live.length > 1 ? "s" : "";

  return (
    <>
      <PageHead
        title="Projets"
        sub={live.length ? `${live.length} projet${plural} au Royaume.` : "Ce que construisent les membres du serveur."}
      >
        {canCreate && (
          <div className="acts">
            <NewButton />
          </div>
        )}
      </PageHead>
      {projects.length > 0 && (
        <div className="filters">
          <input
            className="inp"
            type="search"
            placeholder="Chercher un nom, une adresse, un membre…"
            aria-label="Chercher un projet"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <fieldset className="seg" aria-label="Choisir les projets affichés">
            {views.map(([value, label]) => (
              <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value)}>
                {label}
              </button>
            ))}
          </fieldset>
          <fieldset className="seg" aria-label="Filtrer par type">
            {(["tous", ...KINDS] as const).map((value) => (
              <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>
                {value === "tous" ? "Tous les types" : KIND_LABELS[value].plural}
              </button>
            ))}
          </fieldset>
        </div>
      )}
      {shown.length > 0 ? (
        <section className="cards" aria-label={view === "corbeille" ? "Projets dans la corbeille" : "Projets"}>
          {shown.map((project) =>
            view === "corbeille" ? (
              <Trashed key={project.id} project={project} onChanged={onChanged} />
            ) : (
              <ProjectCard key={project.id} project={project} updatedAt={project.updatedAt} />
            ),
          )}
        </section>
      ) : (
        <div className="card empty">
          {projects.length === 0 ? (
            <>
              <strong>Aucun projet pour le moment</strong>
              {canCreate ? "Crée le premier avec « Nouveau projet »." : "Les projets des membres apparaîtront ici."}
            </>
          ) : (
            <>
              <strong>Aucun projet ne correspond</strong>Essaie une autre recherche ou un autre filtre.
            </>
          )}
        </div>
      )}
    </>
  );
}
