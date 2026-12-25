import { useState } from "react";
import { createProject, type Member, type Project } from "./api";
import { ProjectCard } from "./ProjectCard";
import { type Draft, EMPTY_DRAFT, ProjectForm, problemsOf, toInput } from "./ProjectForm";
import { Link, navigate } from "./router";
import { PageHead, Switch } from "./ui";

export function NewProject({
  projects,
  me,
  onChanged,
}: {
  projects: Project[];
  me: Member;
  onChanged: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [touched, setTouched] = useState<ReadonlySet<keyof Draft>>(new Set());
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problems = problemsOf(draft, projects);
  const owned = projects.filter((project) => project.ownerId === me.id).length;
  const full = !me.founder && owned >= me.projectLimit;

  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setTouched(new Set([...touched, ...(Object.keys(next) as (keyof Draft)[])]));
    setError(null);
  };
  const submit = async () => {
    setTouched(new Set(Object.keys(draft) as (keyof Draft)[]));
    if (Object.keys(problems).length > 0) return;
    setBusy(true);
    try {
      const project = await createProject({ ...toInput(draft), private: isPrivate });
      await onChanged();
      navigate(`/projets/${project.id}`, true);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead
        title="Nouveau projet"
        sub={me.founder ? "Tu pourras tout modifier ensuite." : `${owned} sur ${me.projectLimit} projets utilisés.`}
      />
      {full && (
        <p className="banner">
          Tu as atteint ta limite de projets. Efface un projet de la corbeille, ou demande une place de plus à un
          Fullonce.
        </p>
      )}
      <div className="cols">
        <section className="card" aria-labelledby="new-title">
          <h2 id="new-title">Fiche</h2>
          <ProjectForm
            draft={draft}
            problems={problems}
            touched={touched}
            disabled={busy || full}
            onChange={change}
            onSubmit={submit}
          >
            <Switch
              label="Projet privé"
              hint="Seuls ton équipe et les administrateurs du site le voient."
              checked={isPrivate}
              disabled={busy || full}
              onChange={setPrivate}
            />
            <div className="form-foot">
              <span className="status bad" role="alert">
                {error}
              </span>
              <Link className="btn" href="/projets">
                Annuler
              </Link>
              <button type="submit" className="btn pri" disabled={busy || full}>
                Créer le projet
              </button>
            </div>
          </ProjectForm>
        </section>
        <section className="card preview" aria-labelledby="preview-title">
          <h2 id="preview-title">Aperçu</h2>
          <ProjectCard
            project={{
              ...draft,
              id: "apercu",
              name: draft.name.trim() || "Nom du projet",
              private: isPrivate,
              ownerName: me.displayName,
            }}
          />
          <p className="hint">
            {isPrivate
              ? "Seuls ton équipe et les administrateurs la verront."
              : "Voilà ce que verront les autres membres."}
          </p>
        </section>
      </div>
    </>
  );
}
