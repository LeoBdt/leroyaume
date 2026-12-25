import { useState } from "react";
import { TEAM_ROLES, type TeamRole } from "../../core/project-rules";
import { removeFromTeam, setTeamRole, type TeamMember } from "../api";
import { describeActivity, formatAgo, PROJECT_ROLE_LABELS } from "../labels";
import { Link, navigate } from "../router";
import { Avatar, Confirm, Field, Tag } from "../ui";
import type { Context } from "./context";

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

export function Team({ details, me, members, busy, act }: Context) {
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
    <div className="stack">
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
                      <Avatar id={person.id} name={person.displayName} />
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
      <section className="card" aria-labelledby="activity-title">
        <h2 id="activity-title">Activité</h2>
        <ul className="rows">
          {details.activity.map((entry) => (
            <li key={entry.id}>
              <Avatar id={entry.actorId} name={entry.actorName ?? "?"} />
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
    </div>
  );
}
