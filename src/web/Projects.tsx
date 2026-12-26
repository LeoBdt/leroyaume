import { useState } from "react";
import { KINDS } from "../core/project-rules";
import type { Member, Project } from "./api";
import { deploymentOf, PROVIDER_NAMES, PROVIDERS, STATUSES } from "./deployment";
import { KIND_LABELS } from "./labels";
import { ProjectCard } from "./ProjectCard";
import { ProjectMenu } from "./ProjectMenu";
import { ProjectList, ProjectTable } from "./ProjectTable";
import { TopActions, usePhone } from "./phone";
import { type Filters, NO_FILTER, type Sort, selectProjects } from "./project-list";
import { Link } from "./router";
import { TrashActions, TrashDelay } from "./Trash";
import { Icon, PageHead, Search, Segments, Select } from "./ui";

type View = "list" | "grid";
const VIEW_KEY = "projects-view";

function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list"; // stockage bloqué par le navigateur
  }
}

const NewButton = () => (
  <Link className="btn pri" href="/projets/nouveau">
    <Icon name="plus" />
    Nouveau projet
  </Link>
);

export function Projects({
  projects,
  me,
  onChanged,
}: {
  projects: Project[];
  me: Member;
  onChanged: () => Promise<void>;
}) {
  const [wanted, setFilters] = useState<Filters>(NO_FILTER);
  const [sort, setSort] = useState<Sort>("recent");
  const [view, setView] = useState<View>(storedView);
  const [searching, setSearching] = useState(false);
  const phone = usePhone();

  const live = projects.filter((project) => project.deletedAt === null);
  const trashed = projects.length - live.length;
  // La corbeille vidée, son choix disparaît : on revient à la liste.
  const filters: Filters = wanted.state === "trash" && trashed === 0 ? { ...wanted, state: "all" } : wanted;
  const filter = (change: Partial<Filters>) => setFilters({ ...filters, ...change });
  const active = Object.entries(NO_FILTER).some(([key, value]) => filters[key as keyof Filters] !== value);

  const shown = selectProjects(projects, filters, sort);
  const online = live.filter((project) => deploymentOf(project).status === "ok").length;
  const canCreate = me.permissions.includes("projects.create");

  const changeView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Le choix vaudra pour cette page seulement.
    }
  };

  const none = (
    <div className="card empty">
      {active ? (
        <>
          <strong>Aucun projet ne correspond</strong>
          <button type="button" className="btn" onClick={() => setFilters(NO_FILTER)}>
            Effacer les filtres
          </button>
        </>
      ) : (
        <strong>Aucun projet</strong>
      )}
    </div>
  );
  const sorting = (
    <Select
      label="Tri"
      value={sort}
      options={[
        ["recent", "Plus récents"],
        ["name", "Par nom"],
        ["state", "Par état"],
      ]}
      onChange={setSort}
    />
  );

  if (phone) {
    // Une puce par filtre : la toucher de nouveau le retire.
    const chip = <K extends "provider" | "kind" | "state">(key: K, value: Filters[K], label: string) => (
      <button
        type="button"
        className="chip"
        key={`${key}-${value}`}
        aria-pressed={filters[key] === value}
        onClick={() => filter({ [key]: filters[key] === value ? "all" : value })}
      >
        {label}
      </button>
    );
    const unfiltered = (["provider", "kind", "state"] as const).every((key) => filters[key] === "all");
    return (
      <>
        <TopActions>
          <button
            type="button"
            className="btn ghost icon"
            aria-label="Chercher un projet"
            aria-expanded={searching}
            onClick={() => {
              setSearching(!searching);
              filter({ query: "" });
            }}
          >
            <Icon name="search" />
          </button>
          {canCreate && (
            <Link className="btn icon" href="/projets/nouveau" aria-label="Nouveau projet">
              <Icon name="plus" />
            </Link>
          )}
        </TopActions>
        {searching && (
          <Search
            label="Filtrer les projets"
            placeholder="Nom, adresse, dépôt, membre…"
            value={filters.query}
            autoFocus
            onChange={(query) => filter({ query })}
          />
        )}
        <fieldset className="chips" aria-label="Filtrer les projets">
          <button
            type="button"
            className="chip"
            aria-pressed={unfiltered}
            onClick={() => setFilters({ ...NO_FILTER, query: filters.query })}
          >
            Tous
          </button>
          {chip("state", "mine", "Les miens")}
          {(["bad", "ok", "off", "never"] as const).map((name) => chip("state", name, STATUSES[name].plural))}
          {KINDS.map((name) => chip("kind", name, KIND_LABELS[name].plural))}
          {PROVIDER_NAMES.map((name) => chip("provider", name, PROVIDERS[name]))}
          {trashed > 0 && chip("state", "trash", `Corbeille (${trashed})`)}
          {sorting}
        </fieldset>
        {shown.length === 0 ? none : <ProjectList projects={shown} onChanged={onChanged} />}
      </>
    );
  }

  const count =
    filters.state === "trash"
      ? `${shown.length} dans la corbeille`
      : `${shown.length}${active ? ` sur ${live.length}` : ""} projet${(active ? live.length : shown.length) > 1 ? "s" : ""} · ${online} en ligne`;

  return (
    <>
      <PageHead title="Projets" sub={count}>
        {canCreate && (
          <div className="acts">
            <NewButton />
          </div>
        )}
      </PageHead>
      <div className="filters">
        <Search
          label="Filtrer les projets"
          placeholder="Filtrer par nom, adresse, dépôt, membre…"
          value={filters.query}
          onChange={(query) => filter({ query })}
        />
        <Segments
          label="Filtrer par hébergeur"
          value={filters.provider}
          options={[["all", "Tous"], ...PROVIDER_NAMES.map((name) => [name, PROVIDERS[name]] as const)]}
          onChange={(provider) => filter({ provider })}
        />
        <div className="end-group">
          <Select
            label="Type"
            value={filters.kind}
            options={[["all", "Tous les types"], ...KINDS.map((name) => [name, KIND_LABELS[name].plural] as const)]}
            onChange={(kind) => filter({ kind })}
          />
          <Select
            label="État"
            value={filters.state}
            options={[
              ["all", "Tous les états"],
              ...(["ok", "bad", "off", "never"] as const).map((name) => [name, STATUSES[name].plural] as const),
              ["mine", "Mes projets"],
              ...(trashed > 0 ? ([["trash", `Corbeille (${trashed})`]] as const) : []),
            ]}
            onChange={(state) => filter({ state })}
          />
          {sorting}
          <Segments
            label="Affichage"
            value={view}
            options={[
              ["list", "Liste"],
              ["grid", "Grille"],
            ]}
            onChange={changeView}
          />
        </div>
      </div>
      {shown.length === 0 ? (
        none
      ) : view === "list" ? (
        <ProjectTable projects={shown} onChanged={onChanged} />
      ) : (
        <section className="cards" aria-label="Projets">
          {shown.map((project) =>
            project.deletedAt === null ? (
              <ProjectCard
                key={project.id}
                project={project}
                updatedAt={project.updatedAt}
                menu={<ProjectMenu project={project} />}
              />
            ) : (
              <ProjectCard
                key={project.id}
                project={project}
                foot={
                  <>
                    <TrashDelay project={project} />
                    <TrashActions project={project} onChanged={onChanged} />
                  </>
                }
              />
            ),
          )}
        </section>
      )}
    </>
  );
}
