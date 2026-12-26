import { type MouseEvent, useState } from "react";
import { ROLES, type Role } from "../core/permissions";
import type { MemberSummary, Project } from "./api";
import { formatAgo, formatDate, ROLE_LABELS } from "./labels";
import { TopActions, usePhone } from "./phone";
import { Link, navigate } from "./router";
import { normalize } from "./search";
import { Avatar, Chips, Icon, MemberTags, PageHead, Pill, Search } from "./ui";

/** Raccourci à la souris : toute la ligne ouvre la fiche. Au clavier, c'est le lien du nom qui sert. */
const openRow = (event: MouseEvent, id: string) => {
  if (!(event.target as Element).closest("a")) navigate(`/membres/${id}`);
};

export function Members({ members, projects, meId }: { members: MemberSummary[]; projects: Project[]; meId: string }) {
  const phone = usePhone();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "tous">("tous");
  const wanted = normalize(query.replace(/^@/, ""));
  const shown = members.filter(
    (member) =>
      (role === "tous" || member.role === role) &&
      normalize(`${member.displayName} ${member.username}`).includes(wanted),
  );
  const plural = members.length > 1 ? "s" : "";
  const none = (
    <div className="empty">
      <strong>Aucun membre ne correspond</strong>Essaie un autre nom ou un autre rôle.
    </div>
  );

  if (phone) {
    const owned = (id: string) => {
      const count = projects.filter((project) => project.ownerId === id && project.deletedAt === null).length;
      return `${count} projet${count > 1 ? "s" : ""}`;
    };
    return (
      <>
        <TopActions>
          <button
            type="button"
            className="btn ghost icon"
            aria-label="Chercher un membre"
            aria-expanded={searching}
            onClick={() => {
              setSearching(!searching);
              setQuery("");
            }}
          >
            <Icon name="search" />
          </button>
        </TopActions>
        {searching && (
          <Search label="Chercher un membre" placeholder="Nom ou pseudo…" value={query} autoFocus onChange={setQuery} />
        )}
        <Chips
          label="Filtrer par rôle"
          value={role}
          options={[["tous", "Tous"], ...ROLES.map((name) => [name, ROLE_LABELS[name].name] as const)]}
          onChange={setRole}
        />
        {shown.length === 0 ? (
          <div className="card">{none}</div>
        ) : (
          <ul className="plist" aria-label="Liste des membres">
            {shown.map((member) => (
              <li key={member.id}>
                <Link className="prow" href={`/membres/${member.id}`}>
                  <Avatar id={member.id} name={member.displayName} />
                  <span className="t">
                    <strong>
                      {member.displayName}
                      {member.id === meId && <span className="soft"> (toi)</span>}
                    </strong>
                    <small className="trunc">
                      {member.founder ? "Fondateur" : ROLE_LABELS[member.role].name}, {owned(member.id)}
                    </small>
                  </span>
                  {member.suspended && <Pill tone="bad">Suspendu</Pill>}
                  <Icon name="chevron" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <>
      <PageHead
        title="Membres"
        sub={`${members.length} personne${plural} du serveur déjà passée${plural} par le site.`}
      />
      <div className="stats">
        {ROLES.map((name) => (
          <div className="card stat" key={name}>
            <h2>{ROLE_LABELS[name].name}</h2>
            <div className="v">{members.filter((member) => member.role === name).length}</div>
            <p>{ROLE_LABELS[name].hint}</p>
          </div>
        ))}
      </div>
      <section className="card flush" aria-label="Liste des membres">
        <div className="toolbar">
          <input
            className="inp"
            type="search"
            placeholder="Chercher un nom ou un pseudo…"
            aria-label="Chercher un membre"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <fieldset className="seg" aria-label="Filtrer par rôle">
            {(["tous", ...ROLES] as const).map((name) => (
              <button type="button" key={name} aria-pressed={role === name} onClick={() => setRole(name)}>
                {name === "tous" ? "Tous" : ROLE_LABELS[name].name}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Membre</th>
                <th>Rôle</th>
                <th>Dernière connexion</th>
                <th className="end">Arrivé le</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((member) => (
                <tr key={member.id} className="click" onClick={(event) => openRow(event, member.id)}>
                  <td>
                    <div className="cell">
                      <Avatar id={member.id} name={member.displayName} />
                      <span className="t">
                        <Link href={`/membres/${member.id}`}>{member.displayName}</Link>
                        {member.id === meId && <span className="soft"> (toi)</span>}
                        <small className="mono">@{member.username}</small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <MemberTags member={member} />
                  </td>
                  <td className="soft">{formatAgo(member.lastLoginAt)}</td>
                  <td className="soft end">{formatDate(member.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && none}
      </section>
    </>
  );
}
