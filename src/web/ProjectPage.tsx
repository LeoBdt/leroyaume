import { useCallback, useEffect, useState } from "react";
import { TEAM_ROLES, type TeamRole, TRASH_DAYS } from "../core/project-rules";
import {
  ApiError,
  fetchProject,
  type Member,
  type MemberSummary,
  type Project,
  type ProjectDetails,
  removeFromTeam,
  setTeamRole,
  type TeamMember,
  transferProject,
  trashProject,
  updateProject,
} from "./api";
import { addressOf, describeActivity, formatAgo, formatDate, KIND_LABELS, PROJECT_ROLE_LABELS } from "./labels";
import { PrivateTag } from "./ProjectCard";
import { type Draft, ProjectForm, problemsOf, toDraft, toInput } from "./ProjectForm";
import { Link, navigate } from "./router";
import { Avatar, Confirm, Field, Notice, ProjectIcon, Switch, Tabs, Tag } from "./ui";

export type ProjectTab = "" | "equipe" | "reglages";

interface Context {
  details: ProjectDetails;
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  busy: boolean;
  /** Exécute une action puis relit le projet. Renvoie `true` si elle a réussi. */
  act: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
}

function Sheet({ project }: { project: Project }) {
  return (
    <section className="card" aria-labelledby="sheet-title">
      <h2 id="sheet-title">Fiche</h2>
      <dl className="kv">
        <dt>Type</dt>
        <dd>{KIND_LABELS[project.kind].name}</dd>
        <dt>Adresse</dt>
        <dd>{addressOf(project) ? <span className="mono">{addressOf(project)}</span> : "Aucune"}</dd>
        {project.repository !== undefined && (
          <>
            <dt>Dépôt</dt>
            <dd>
              {project.repository ? (
                <a
                  className="mono link"
                  href={`https://github.com/${project.repository}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {project.repository}
                </a>
              ) : (
                "Aucun"
              )}
            </dd>
          </>
        )}
        <dt>Propriétaire</dt>
        <dd>
          <Link className="link" href={`/membres/${project.ownerId}`}>
            {project.ownerName}
          </Link>
        </dd>
        <dt>Visibilité</dt>
        <dd>{project.private ? "Privé" : "Visible par les membres"}</dd>
        <dt>Créé le</dt>
        <dd>{formatDate(project.createdAt)}</dd>
      </dl>
    </section>
  );
}

function Overview({ details, members }: Context) {
  return (
    <div className="cols">
      <section className="card" aria-labelledby="activity-title">
        <h2 id="activity-title">Activité</h2>
        <ul className="rows">
          {details.activity.map((entry) => (
            <li key={entry.id}>
              <Avatar name={entry.actorName ?? "?"} />
              <div className="t">
                {describeActivity(entry, members, true).what}
                <small>
                  {entry.actorName ?? "Ancien membre"}, {formatAgo(Date.parse(entry.at))}
                </small>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <Sheet project={details.project} />
    </div>
  );
}

function RoleSelect(props: {
  label: string;
  id?: string;
  value: TeamRole;
  disabled: boolean;
  onChange: (role: TeamRole) => void;
}) {
  return (
    <select
      className="inp"
      id={props.id}
      aria-label={props.label}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value as TeamRole)}
    >
      {TEAM_ROLES.map((role) => (
        <option key={role} value={role}>
          {PROJECT_ROLE_LABELS[role].name}
        </option>
      ))}
    </select>
  );
}

function Team({ details, me, members, busy, act }: Context) {
  const { project, team } = details;
  const candidates = members.filter(
    (member) => !member.suspended && member.id !== me.id && !team.some((other) => other.id === member.id),
  );
  const [chosen, setChosen] = useState("");
  const [role, setRole] = useState<TeamRole>("contributeur");
  const [leaving, setLeaving] = useState<TeamMember | null>(null);
  const picked = candidates.some((member) => member.id === chosen) ? chosen : (candidates[0]?.id ?? "");

  const remove = async (person: TeamMember) => {
    setLeaving(null);
    const removed = await act(
      () => removeFromTeam(project.id, person.id),
      `${person.displayName} n'est plus dans l'équipe.`,
    );
    if (removed && person.id === me.id && project.private && !project.access.own) navigate("/projets", true);
  };

  return (
    <section className="card flush team" aria-labelledby="team-title">
      <h2 id="team-title">Équipe</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Membre</th>
              <th>Rôle</th>
              <th>Ce qu'il permet</th>
              <th className="end">Actions</th>
            </tr>
          </thead>
          <tbody>
            {team.map((person) => (
              <tr key={person.id}>
                <td>
                  <div className="cell">
                    <Avatar name={person.displayName} />
                    <span className="t">
                      <Link href={`/membres/${person.id}`}>{person.displayName}</Link>
                      {person.id === me.id && <span className="soft"> (toi)</span>}
                      <small className="mono">@{person.username}</small>
                    </span>
                  </div>
                </td>
                <td>
                  {person.role === "proprietaire" || person.id === me.id || !project.access.manage ? (
                    <Tag>{PROJECT_ROLE_LABELS[person.role].name}</Tag>
                  ) : (
                    <RoleSelect
                      label={`Rôle de ${person.displayName}`}
                      value={person.role}
                      disabled={busy}
                      onChange={(next) => act(() => setTeamRole(project.id, person.id, next), "Rôle enregistré.")}
                    />
                  )}
                </td>
                <td className="soft">{PROJECT_ROLE_LABELS[person.role].hint}</td>
                <td className="end">
                  {person.role !== "proprietaire" && (project.access.manage || person.id === me.id) && (
                    <button type="button" className="btn danger" disabled={busy} onClick={() => setLeaving(person)}>
                      {person.id === me.id ? "Quitter" : "Retirer"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {project.access.manage &&
        (candidates.length > 0 ? (
          <form
            className="adder"
            onSubmit={(event) => {
              event.preventDefault();
              act(() => setTeamRole(project.id, picked, role), "Équipe mise à jour.");
            }}
          >
            <Field label="Ajouter un membre">
              {(field) => (
                <select
                  {...field}
                  className="inp"
                  value={picked}
                  disabled={busy}
                  onChange={(event) => setChosen(event.target.value)}
                >
                  {candidates.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName} (@{member.username})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Rôle">
              {(field) => <RoleSelect id={field.id} label="Rôle" value={role} disabled={busy} onChange={setRole} />}
            </Field>
            <button type="submit" className="btn pri" disabled={busy}>
              Ajouter
            </button>
          </form>
        ) : (
          <p className="adder hint">Tous les membres déjà passés par le site sont dans l'équipe.</p>
        ))}
      {leaving && (
        <Confirm
          title={leaving.id === me.id ? `Quitter ${project.name} ?` : `Retirer ${leaving.displayName} de l'équipe ?`}
          action={leaving.id === me.id ? "Quitter le projet" : "Retirer"}
          danger
          onConfirm={() => remove(leaving)}
          onClose={() => setLeaving(null)}
        >
          <p>
            {leaving.id === me.id
              ? "Tu n'auras plus accès à ses détails. Pour revenir, il faudra qu'on t'y ajoute de nouveau."
              : "Cette personne n'aura plus accès aux détails du projet. Tu pourras l'ajouter de nouveau."}
          </p>
        </Confirm>
      )}
    </section>
  );
}

function General({ details, projects, busy, act }: Context) {
  const { project } = details;
  const initial = toDraft(project);
  const [draft, setDraft] = useState<Draft>(initial);
  const problems = problemsOf(draft, projects, project.id);
  const [before, after] = [toInput(initial), toInput(draft)];
  const changed = Object.fromEntries(
    Object.entries(after).filter(([key, value]) => before[key as keyof typeof before] !== value),
  );
  const valid = Object.keys(problems).length === 0;
  const dirty = Object.keys(changed).length > 0 || !valid;
  return (
    <section className="card" aria-labelledby="general-title">
      <h2 id="general-title">Général</h2>
      <ProjectForm
        draft={draft}
        problems={problems}
        touched={new Set(Object.keys(draft) as (keyof Draft)[])}
        disabled={busy}
        addressLocked={!project.access.manage}
        onChange={(change) => setDraft({ ...draft, ...change })}
        onSubmit={() => dirty && valid && act(() => updateProject(project.id, changed), "Fiche enregistrée.")}
      >
        <div className="form-foot">
          <button type="button" className="btn" disabled={busy || !dirty} onClick={() => setDraft(initial)}>
            Annuler
          </button>
          <button type="submit" className="btn pri" disabled={busy || !dirty || !valid}>
            Enregistrer
          </button>
        </div>
      </ProjectForm>
    </section>
  );
}

function Settings(context: Context) {
  const { details, busy, act } = context;
  const { project, team } = details;
  const heirs = team.filter((person) => person.role !== "proprietaire");
  const [chosen, setChosen] = useState("");
  const [asking, setAsking] = useState<"ceder" | "supprimer" | null>(null);
  const heir = heirs.find((person) => person.id === chosen) ?? heirs[0];

  const transfer = async () => {
    setAsking(null);
    if (heir) await act(() => transferProject(project.id, heir.id), `Le projet est maintenant à ${heir.displayName}.`);
  };
  const trash = async () => {
    setAsking(null);
    if (await act(() => trashProject(project.id))) navigate("/projets", true);
  };

  return (
    <div className={project.access.own || project.access.remove ? "cols" : "cols one"}>
      {/* La clé remet le formulaire à jour quand la fiche change, sans perdre une saisie pour autre chose. */}
      <General key={JSON.stringify(toDraft(project))} {...context} />
      {(project.access.own || project.access.remove) && (
        <div className="col">
          {project.access.own && (
            <>
              <section className="card" aria-labelledby="visibility-title">
                <h2 id="visibility-title">Visibilité</h2>
                <Switch
                  label="Projet privé"
                  hint="Seuls l'équipe et les administrateurs du site le voient."
                  checked={project.private}
                  disabled={busy}
                  onChange={(next) =>
                    act(() => updateProject(project.id, { private: next }), next ? "Projet privé." : "Projet visible.")
                  }
                />
              </section>
              <section className="card sensitive" aria-labelledby="transfer-title">
                <h2 id="transfer-title">Céder le projet</h2>
                <p>Le nouveau propriétaire décide de tout. L'ancien reste dans l'équipe comme Gérant.</p>
                {heir ? (
                  <>
                    <select
                      className="inp"
                      aria-label="Nouveau propriétaire"
                      value={heir.id}
                      disabled={busy}
                      onChange={(event) => setChosen(event.target.value)}
                    >
                      {heirs.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.displayName} (@{person.username})
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn" disabled={busy} onClick={() => setAsking("ceder")}>
                      Céder le projet
                    </button>
                  </>
                ) : (
                  <p className="hint">Ajoute d'abord cette personne à l'équipe.</p>
                )}
              </section>
            </>
          )}
          {project.access.remove && (
            <section className="card sensitive" aria-labelledby="delete-title">
              <h2 id="delete-title">Supprimer le projet</h2>
              <p>Il va dans la corbeille pendant {TRASH_DAYS} jours, le temps de changer d'avis.</p>
              <button type="button" className="btn danger" disabled={busy} onClick={() => setAsking("supprimer")}>
                Supprimer le projet
              </button>
            </section>
          )}
        </div>
      )}
      {asking === "ceder" && heir && (
        <Confirm
          title={`Céder ${project.name} à ${heir.displayName} ?`}
          action="Céder le projet"
          onConfirm={transfer}
          onClose={() => setAsking(null)}
        >
          <p>Cette personne pourra tout faire sur le projet, y compris te retirer de l'équipe ou le supprimer.</p>
        </Confirm>
      )}
      {asking === "supprimer" && (
        <Confirm
          title={`Supprimer ${project.name} ?`}
          action="Mettre à la corbeille"
          danger
          onConfirm={trash}
          onClose={() => setAsking(null)}
        >
          <p>
            Il disparaît du site pour tout le monde. Tu peux le restaurer pendant {TRASH_DAYS} jours, puis il est effacé
            pour de bon. Son adresse reste bloquée pendant ce temps.
          </p>
        </Confirm>
      )}
    </div>
  );
}

export function ProjectPage(props: {
  id: string;
  tab: ProjectTab;
  me: Member;
  members: MemberSummary[];
  projects: Project[];
  onChanged: () => Promise<void>;
}) {
  const { id, tab, onChanged } = props;
  const [details, setDetails] = useState<ProjectDetails | null>(null);
  const [failure, setFailure] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "" | "bad"; text: string; tab: ProjectTab } | null>(null);

  const load = useCallback(() => fetchProject(id).then(setDetails), [id]);
  useEffect(() => {
    load().catch(setFailure);
  }, [load]);

  const act: Context["act"] = async (action, done) => {
    setBusy(true);
    setStatus(null);
    try {
      await action();
      if (done) setStatus({ tone: "", text: done, tab });
      await Promise.all([
        onChanged(),
        // Après une suppression ou un départ, le projet peut ne plus être visible : ce n'est pas une erreur.
        load().catch((error) => {
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }),
      ]);
      return true;
    } catch (error) {
      setStatus({ tone: "bad", text: (error as Error).message, tab });
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (failure instanceof ApiError && failure.status === 404) {
    return (
      <Notice page title="Ce projet est introuvable">
        Il a été supprimé, ou il est privé et tu n'es pas dans son équipe.
      </Notice>
    );
  }
  if (failure) {
    return (
      <Notice page title="Le projet ne s'affiche pas">
        {failure.message}
      </Notice>
    );
  }
  if (!details) return <div aria-busy="true" />;

  const { project } = details;
  const base = `/projets/${project.id}`;
  const context: Context = { ...props, details, busy, act };
  const allowed =
    tab === "" || (tab === "equipe" ? project.access.details : project.access.edit || project.access.remove);

  return (
    <>
      <header className="head">
        <ProjectIcon id={project.id} name={project.name} large />
        <div className="ident">
          <div className="flex wrap">
            <h1>{project.name}</h1>
            <Tag>{KIND_LABELS[project.kind].name}</Tag>
            {project.private && <PrivateTag />}
          </div>
          <p className="sub">{project.description || "Pas encore de description."}</p>
        </div>
      </header>
      {status?.tab === tab && (
        <p className={`banner ${status.tone}`} role={status.tone === "bad" ? "alert" : "status"}>
          {status.text}
        </p>
      )}
      {project.access.details && project.deletedAt === null && (
        <Tabs
          label="Sections du projet"
          items={[
            { href: base, label: "Aperçu", active: tab === "" },
            { href: `${base}/equipe`, label: "Équipe", active: tab === "equipe" },
            ...(project.access.edit || project.access.remove
              ? [{ href: `${base}/reglages`, label: "Réglages", active: tab === "reglages" }]
              : []),
          ]}
        />
      )}
      {project.deletedAt !== null ? (
        <Notice title="Ce projet est dans la corbeille">
          <p>Restaure-le depuis la liste des projets pour y toucher de nouveau.</p>
          <Link className="btn" href="/projets">
            Voir les projets
          </Link>
        </Notice>
      ) : !allowed ? (
        <Notice title="Cette page est réservée à l'équipe du projet" />
      ) : tab === "equipe" ? (
        <Team {...context} />
      ) : tab === "reglages" ? (
        <Settings {...context} />
      ) : project.access.details ? (
        <Overview {...context} />
      ) : (
        <div className="cols one">
          <Sheet project={project} />
        </div>
      )}
    </>
  );
}
