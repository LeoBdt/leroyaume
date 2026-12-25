import { type MouseEvent, useState } from "react";
import { ROLES, type Role } from "../core/permissions";
import type { MemberSummary } from "./api";
import { formatAgo, formatDate, ROLE_LABELS } from "./labels";
import { Link, navigate } from "./router";
import { Avatar, MemberTags, PageHead } from "./ui";

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Raccourci à la souris : toute la ligne ouvre la fiche. Au clavier, c'est le lien du nom qui sert. */
const openRow = (event: MouseEvent, id: string) => {
  if (!(event.target as Element).closest("a")) navigate(`/membres/${id}`);
};

export function Members({ members, meId }: { members: MemberSummary[]; meId: string }) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role | "tous">("tous");
  const wanted = normalize(query.replace(/^@/, ""));
  const shown = members.filter(
    (member) =>
      (role === "tous" || member.role === role) &&
      normalize(`${member.displayName} ${member.username}`).includes(wanted),
  );
  const plural = members.length > 1 ? "s" : "";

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
                      <Avatar name={member.displayName} />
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
        {shown.length === 0 && (
          <div className="empty">
            <strong>Aucun membre ne correspond</strong>Essaie un autre nom ou un autre rôle.
          </div>
        )}
      </section>
    </>
  );
}
