import { useState } from "react";
import {
  effectivePermissions,
  includesAll,
  type Overrides,
  PERMISSIONS,
  type Permission,
  ROLE_PERMISSIONS,
  ROLES,
  type Role,
} from "../core/permissions";
import { type Member, type MemberChange, type MemberSummary, type Project, updateMember } from "./api";
import { HostAccountsCard } from "./HostAccounts";
import { addressOf, formatAgo, formatDate, KIND_LABELS, mainService, PERMISSION_LABELS, ROLE_LABELS } from "./labels";
import { BottomBar, TopIdentity, usePhone } from "./phone";
import { GithubCard } from "./Repository";
import { Link } from "./router";
import { Avatar, Confirm, MemberTags, ProjectIcon, Switch } from "./ui";

type Props = { member: MemberSummary; me: Member; projects: Project[]; onUpdated: (member: MemberSummary) => void };

const isDetailed = (member: MemberSummary): member is Member => member.permissions !== undefined;

/** Pourquoi la personne connectée ne peut pas modifier ces droits, ou `null` si elle le peut. */
function lockedBecause(me: Member, member: Member): string | null {
  if (member.founder) return "Les fondateurs ont tous les droits, et personne ne peut les leur retirer.";
  if (member.id === me.id) return "Tu ne peux pas modifier tes propres droits.";
  if (!includesAll(me.permissions, member.permissions)) return "Cette personne a des droits que tu n'as pas.";
  return null;
}

/** On ne donne que ce qu'on a, et seul quelqu'un qui a tous les droits désigne qui les gère. */
const canToggle = (me: Member, member: Member, permission: Permission) =>
  me.permissions.includes(permission) &&
  (permission !== "rights.manage" ||
    member.permissions.includes(permission) ||
    includesAll(me.permissions, PERMISSIONS));

function Rights({ member, me, onUpdated }: { member: Member; me: Member; onUpdated: Props["onUpdated"] }) {
  const [role, setRole] = useState<Role>(member.role);
  const [overrides, setOverrides] = useState<Overrides>(member.overrides);
  const [limit, setLimit] = useState(String(member.projectLimit));
  const [status, setStatus] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const phone = usePhone();

  const locked = lockedBecause(me, member);
  const inherited = ROLE_PERMISSIONS[role];
  const active = effectivePermissions(role, overrides, member.founder);
  const limitValue = Number(limit);
  const limitValid = /^\d{1,3}$/.test(limit) && limitValue <= 100;

  const changed = PERMISSIONS.filter((permission) => {
    const before = role === member.role ? member.overrides[permission] : undefined;
    return overrides[permission] !== before;
  });
  const change: MemberChange = {
    ...(role !== member.role && { role }),
    ...(limitValid && limitValue !== member.projectLimit && { projectLimit: limitValue }),
    ...(changed.length > 0 && {
      permissions: Object.fromEntries(changed.map((permission) => [permission, overrides[permission] ?? null])),
    }),
  };
  const dirty = Object.keys(change).length > 0;

  const chooseRole = (next: Role) => {
    setRole(next);
    setOverrides(next === member.role ? member.overrides : {});
    setStatus(null);
  };
  const toggle = (permission: Permission, on: boolean) => {
    const { [permission]: _previous, ...rest } = overrides;
    setOverrides(on === inherited.includes(permission) ? rest : { ...rest, [permission]: on });
    setStatus(null);
  };
  const reset = () => {
    setRole(member.role);
    setOverrides(member.overrides);
    setLimit(String(member.projectLimit));
    setStatus(null);
  };
  const save = async () => {
    setConfirming(false);
    setBusy(true);
    try {
      const updated = await updateMember(member.id, change);
      onUpdated(updated);
      if (isDetailed(updated)) setOverrides(updated.overrides);
      setStatus({ tone: "ok", text: "Droits enregistrés." });
    } catch (error) {
      setStatus({ tone: "bad", text: (error as Error).message });
    }
    setBusy(false);
  };
  // Donner la gestion des droits ou des paramètres mérite une confirmation.
  const sensitive = (["rights.manage", "settings.manage"] as const).some(
    (permission) => active.includes(permission) && !member.permissions.includes(permission),
  );

  const cancel = (
    <button type="button" className="btn" disabled={busy || (!dirty && limitValid)} onClick={reset}>
      Annuler
    </button>
  );
  const saving = (
    <button
      type="button"
      className="btn pri"
      disabled={busy || !dirty || !limitValid}
      onClick={() => (sensitive ? setConfirming(true) : save())}
    >
      Enregistrer
    </button>
  );

  return (
    <section className="card" aria-labelledby="rights-title">
      <h2 id="rights-title">Rôle et droits</h2>
      {locked && <p className="banner">{locked}</p>}
      <div className="roles">
        {ROLES.map((name) => (
          <button
            type="button"
            className="opt"
            key={name}
            aria-pressed={role === name}
            disabled={locked !== null || busy || !includesAll(me.permissions, ROLE_PERMISSIONS[name])}
            onClick={() => chooseRole(name)}
          >
            <strong>{ROLE_LABELS[name].name}</strong>
            <span>{ROLE_LABELS[name].hint}</span>
          </button>
        ))}
      </div>
      <p className="hint">Le rôle donne les droits de départ. Tu peux ensuite ajuster chacun d'eux.</p>
      <div className="rights">
        {PERMISSIONS.map((permission) => {
          const on = active.includes(permission);
          const adjusted = !member.founder && on !== inherited.includes(permission);
          return (
            <div className="right-row" key={permission}>
              <Switch
                label={PERMISSION_LABELS[permission].name}
                hint={PERMISSION_LABELS[permission].hint}
                checked={on}
                disabled={locked !== null || busy || !canToggle(me, member, permission)}
                onChange={(next) => toggle(permission, next)}
              />
              {adjusted && <span className={on ? "pill info" : "pill off"}>{on ? "Ajouté" : "Retiré"}</span>}
            </div>
          );
        })}
      </div>
      <div className="limit">
        <label htmlFor="limit">
          <strong>Nombre de projets</strong>
          <small>{limitValid ? "Au maximum, entre 0 et 100." : "Entre un nombre de 0 à 100."}</small>
        </label>
        <input
          id="limit"
          className="inp"
          inputMode="numeric"
          value={limit}
          aria-invalid={!limitValid}
          disabled={locked !== null || busy}
          onChange={(event) => {
            setLimit(event.target.value);
            setStatus(null);
          }}
        />
      </div>
      {!locked &&
        (phone ? (
          <>
            <p className={`status below ${status?.tone ?? ""}`} role="status">
              {status?.text}
            </p>
            {(dirty || !limitValid) && (
              <BottomBar>
                {cancel}
                {saving}
              </BottomBar>
            )}
          </>
        ) : (
          <div className="form-foot">
            <span className={`status ${status?.tone ?? ""}`} role="status">
              {status?.text}
            </span>
            {cancel}
            {saving}
          </div>
        ))}
      {confirming && (
        <Confirm
          title={`Donner ces droits à ${member.displayName} ?`}
          action="Donner les droits"
          onConfirm={save}
          onClose={() => setConfirming(false)}
        >
          <p>Cette personne pourra modifier les droits d'autres membres ou les paramètres du site.</p>
        </Confirm>
      )}
    </section>
  );
}

export function MemberPage({ member, me, projects, onUpdated }: Props) {
  const owned = projects.filter((project) => project.ownerId === member.id && project.deletedAt === null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhone();

  const canSuspend =
    me.permissions.includes("members.suspend") &&
    !member.founder &&
    member.id !== me.id &&
    (me.permissions.includes("rights.manage") || (member.role === "utilisateur" && !member.suspended));

  const setSuspended = async (suspended: boolean) => {
    setConfirming(false);
    setError(null);
    try {
      onUpdated(await updateMember(member.id, { suspended }));
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  const suspending = member.suspended ? (
    <button type="button" className={phone ? "prow" : "btn"} onClick={() => setSuspended(false)}>
      {phone ? <strong className="t">Rétablir l'accès</strong> : "Rétablir l'accès"}
    </button>
  ) : (
    <button type="button" className={phone ? "prow danger" : "btn danger"} onClick={() => setConfirming(true)}>
      {phone ? <strong className="t">Suspendre l'accès</strong> : "Suspendre l'accès"}
    </button>
  );

  const identity = (
    <>
      <h1 className={phone ? "trunc" : undefined}>{member.displayName}</h1>
      <div className="flex wrap">
        <span className="mono soft">@{member.username}</span>
        <MemberTags member={member} />
      </div>
    </>
  );
  const rights = isDetailed(member) && <Rights key={member.id} member={member} me={me} onUpdated={onUpdated} />;
  const sheet = (
    <div className="col">
      <section className="card" aria-labelledby="sheet-title">
        <h2 id="sheet-title">Fiche</h2>
        <dl className="kv">
          <dt>Pseudo Discord</dt>
          <dd className="mono">@{member.username}</dd>
          <dt>Rôle</dt>
          <dd>{ROLE_LABELS[member.role].name}</dd>
          <dt>Accès</dt>
          <dd>{member.suspended ? "Suspendu" : "Actif"}</dd>
          <dt>Dernière connexion</dt>
          <dd>{formatAgo(member.lastLoginAt)}</dd>
          <dt>Arrivé le</dt>
          <dd>{formatDate(member.createdAt)}</dd>
        </dl>
      </section>
      {member.id === me.id && <GithubCard />}
      {member.id === me.id && <HostAccountsCard />}
      <section className="card" aria-labelledby="projects-title">
        <h2 id="projects-title">Projets</h2>
        {owned.length > 0 ? (
          <ul className="rows">
            {owned.map((project) => (
              <li key={project.id}>
                <ProjectIcon id={project.id} name={project.name} icon={project.icon} />
                <div className="t">
                  <Link href={`/projets/${project.id}`}>{project.name}</Link>
                  <small>{addressOf(mainService(project)) ?? KIND_LABELS[mainService(project).kind].name}</small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="soft">Aucun projet pour le moment.</p>
        )}
      </section>
    </div>
  );

  return (
    <>
      {phone ? (
        <TopIdentity>
          <Avatar id={member.id} name={member.displayName} />
          <div className="t">{identity}</div>
        </TopIdentity>
      ) : (
        <header className="head">
          <Avatar id={member.id} name={member.displayName} size="lg" />
          <div className="ident">{identity}</div>
          {canSuspend && <div className="acts">{suspending}</div>}
        </header>
      )}
      {error && (
        <p className="banner bad" role="alert">
          {error}
        </p>
      )}
      <div className={rights ? "cols" : "cols one"}>
        {/* Côte à côte sur ordinateur. Sur téléphone, on lit la fiche avant de régler les droits. */}
        {phone && sheet}
        {rights}
        {!phone && sheet}
      </div>
      {canSuspend && phone && <div className="plist">{suspending}</div>}
      {confirming && (
        <Confirm
          title={`Suspendre ${member.displayName} ?`}
          action="Suspendre l'accès"
          danger
          onConfirm={() => setSuspended(true)}
          onClose={() => setConfirming(false)}
        >
          <p>
            Cette personne est déconnectée tout de suite et ne peut plus revenir sur le site. Tu pourras rétablir son
            accès quand tu veux.
          </p>
        </Confirm>
      )}
    </>
  );
}
