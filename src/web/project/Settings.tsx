import { type FormEvent, useState } from "react";
import {
  BUILD_COMMAND_MAX,
  cleanBranch,
  cleanFolder,
  cleanText,
  cleanWatch,
  DESCRIPTION_MAX,
  KINDS,
  NAME_MAX,
  TRASH_DAYS,
} from "../../core/project-rules";
import { transferProject, trashProject, updateProject, updateService } from "../api";
import { PROVIDERS } from "../deployment";
import { addressOf, DOMAIN, KIND_LABELS } from "../labels";
import { RepositoryField } from "../Repository";
import { Link, navigate } from "../router";
import { WATCH_PROBLEM } from "../services/draft";
import { Avatar, CardHead, Choice, Confirm, Field, Icon, Segments, Switch } from "../ui";
import type { Context } from "./context";
import { ReleaseAddress } from "./Domains";
import { HostCard } from "./HostCard";
import { IconCard } from "./IconCard";

function General({ details: { project }, settings, service, busy, act }: Context) {
  const single = project.services.length === 1;
  const initial = {
    name: project.name,
    description: project.description,
    repository: project.repository ?? "",
    branch: settings.branch,
    folder: service.folder ?? "",
    buildCommand: service.buildCommand ?? "",
    watch: service.watch ?? "",
  };
  const [draft, setDraft] = useState(initial);
  const { edit, manage } = project.access;

  const cleaned = {
    name: cleanText(draft.name, 2, NAME_MAX),
    description: cleanText(draft.description, 0, DESCRIPTION_MAX),
    repository: draft.repository || null,
    branch: cleanBranch(draft.branch),
    folder: cleanFolder(draft.folder),
    buildCommand: draft.buildCommand.trim() ? cleanText(draft.buildCommand, 1, BUILD_COMMAND_MAX) : null,
    watch: cleanWatch(draft.watch),
  };
  const problems = {
    name: cleaned.name === null && `Entre 2 et ${NAME_MAX} caractères.`,
    description: cleaned.description === null && `${DESCRIPTION_MAX} caractères au maximum, sur une seule ligne.`,
    repository: null,
    branch: cleaned.branch === null && "Ce n'est pas un nom de branche.",
    folder: cleaned.folder === null && "Ce n'est pas un dossier du dépôt.",
    buildCommand: Boolean(draft.buildCommand.trim()) && !cleaned.buildCommand && "Une seule ligne.",
    watch: cleaned.watch === null && WATCH_PROBLEM,
  };
  const changed = Object.fromEntries(
    Object.entries(cleaned).filter(
      ([key, value]) => (initial[key as keyof typeof initial] || null) !== (value || null),
    ),
  );
  const valid = !Object.values(problems).some(Boolean);
  const dirty = Object.keys(changed).length > 0;

  const input = (key: keyof typeof draft, label: string, allowed: boolean, more: object = {}) => (
    <Field label={label} error={problems[key] || null}>
      {(field) => (
        <input
          {...field}
          className="inp"
          autoComplete="off"
          {...more}
          value={draft[key]}
          disabled={busy || !allowed}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const code = { className: "inp mono", spellCheck: false, autoCapitalize: "none" };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || !valid) return;
    const { folder, buildCommand, watch, ...card } = changed;
    const program = {
      ...(typeof folder === "string" && { folder }),
      ...(buildCommand !== undefined && { buildCommand }),
      ...(typeof watch === "string" && { watch }),
    };
    act(async () => {
      if (Object.keys(card).length > 0) await updateProject(project.id, card);
      if (Object.keys(program).length > 0) await updateService(project.id, service.id, program);
    }, "Réglages enregistrés");
  };
  return (
    <section className="card" aria-labelledby="general-title">
      <CardHead id="general-title" title="Général" />
      <form className="stack" onSubmit={submit} noValidate>
        {input("name", "Nom", edit, { maxLength: NAME_MAX })}
        {input("description", "Description", edit, {
          maxLength: DESCRIPTION_MAX,
          placeholder: "Une phrase pour les autres membres",
        })}
        <RepositoryField
          label="Dépôt GitHub"
          value={draft.repository}
          disabled={busy || !edit}
          onChange={(repository, branch) => setDraft({ ...draft, repository, ...(manage && { branch }) })}
        />
        <div className="pair">
          {input("branch", "Branche de production", manage, code)}
          {single && input("folder", "Dossier", manage, { ...code, placeholder: "racine du dépôt" })}
        </div>
        {single &&
          input("buildCommand", "Commande de build ou Dockerfile", manage, {
            ...code,
            placeholder: "détecté automatiquement",
          })}
        {single && (
          <Field
            label="Dossiers surveillés"
            hint="Un push qui n'y touche pas ne redéploie pas."
            error={problems.watch || null}
          >
            {(field) => (
              <input
                {...field}
                {...code}
                autoComplete="off"
                placeholder="tout le dépôt"
                value={draft.watch}
                disabled={busy || !manage}
                onChange={(event) => setDraft({ ...draft, watch: event.target.value })}
              />
            )}
          </Field>
        )}
        <div>
          <button type="submit" className="btn pri" disabled={busy || !edit || !dirty || !valid}>
            Enregistrer
          </button>
        </div>
      </form>
    </section>
  );
}

function Nature(context: Context) {
  const { details, service, busy, act } = context;
  const { project } = details;
  const [removing, setRemoving] = useState(false);
  const address = addressOf(service);
  const locked = busy || !project.access.manage;
  return (
    <section className="card" aria-labelledby="nature-title">
      <CardHead id="nature-title" title="Nature du projet">
        <Segments
          label="Type"
          value={service.kind}
          disabled={busy || !project.access.edit}
          options={KINDS.map((kind) => [kind, KIND_LABELS[kind].name] as const)}
          onChange={(kind) =>
            kind !== service.kind &&
            act(() => updateService(project.id, service.id, { kind }), `Type du projet : ${KIND_LABELS[kind].name}`)
          }
        />
      </CardHead>
      <p className="soft para">{KIND_LABELS[service.kind].hint}</p>
      <div className="stack">
        <Switch
          label="Adresse publique"
          hint={
            address
              ? `Réservée : ${address}. Désactiver libère cette adresse.`
              : `Un sous-domaine en .${DOMAIN}, pour être ouvert ou appelé depuis Internet.`
          }
          checked={address !== null}
          disabled={locked}
          onChange={(on) => (on ? navigate(`/projets/${project.id}/domaines`) : setRemoving(true))}
        />
      </div>
      {removing && <ReleaseAddress {...context} onClose={() => setRemoving(false)} />}
    </section>
  );
}

/** Avec un seul service, ses réglages sont ici. Avec plusieurs, ils ont leur onglet. */
function ServicesLink({ details: { project }, busy }: Context) {
  const page = `/projets/${project.id}/services`;
  const several = project.services.length > 1;
  return (
    <section className="card" aria-labelledby="services-title">
      <CardHead id="services-title" title="Services">
        <button
          type="button"
          className="btn sm"
          disabled={busy || (!several && !project.access.manage)}
          onClick={() => navigate(page)}
        >
          <Icon name={several ? "gear" : "plus"} />
          {several ? "Régler les services" : "Ajouter un service"}
        </button>
      </CardHead>
      <p className="soft">
        {several
          ? project.services.map(({ name }) => name).join(", ")
          : "Un bot et son site, par exemple : chacun a son adresse et ses réglages."}
      </p>
    </section>
  );
}

function Automations({ details: { project }, settings, busy, act }: Context) {
  const flag = (key: "autoDeploy" | "waitCi" | "previews" | "announce", label: string, hint: string, off = false) => (
    <Switch
      label={label}
      hint={hint}
      checked={settings[key]}
      disabled={busy || off || !project.access.manage}
      onChange={(on) => act(() => updateProject(project.id, { [key]: on }), `${label} : ${on ? "oui" : "non"}`)}
    />
  );
  return (
    <section className="card" aria-labelledby="automations-title">
      <CardHead id="automations-title" title="Automatismes" />
      <div className="stack">
        {flag("autoDeploy", "Déployer à chaque push", `Seulement sur la branche ${settings.branch}.`)}
        {flag(
          "waitCi",
          "Attendre la CI",
          "Déploie quand GitHub Actions a réussi. Sans CI, le déploiement part tout de suite.",
          !settings.autoDeploy,
        )}
        {project.services.some(({ kind }) => kind === "site") &&
          flag("previews", "Aperçus de branches", "Chaque autre branche reçoit sa propre adresse temporaire.")}
        {flag("announce", "Annonces Discord", "Publie les mises en ligne et les échecs dans #projets.")}
      </div>
    </section>
  );
}

function Owner({ details: { project, team }, busy, act }: Context) {
  const heirs = team.filter((person) => person.role !== "proprietaire");
  const [asking, setAsking] = useState(false);
  const [chosen, setChosen] = useState("");
  const heir = heirs.find((person) => person.id === chosen) ?? heirs[0];
  const transfer = () => {
    setAsking(false);
    if (heir) act(() => transferProject(project.id, heir.id), `${project.name} est maintenant à ${heir.displayName}`);
  };
  return (
    <section className="card" aria-labelledby="owner-title">
      <CardHead id="owner-title" title="Responsable">
        <Link className="flex" href={`/membres/${project.ownerId}`}>
          <Avatar id={project.ownerId} name={project.ownerName} size="sm" />
          {project.ownerName}
        </Link>
      </CardHead>
      <p className="soft para">Le responsable peut déployer, modifier ces réglages et supprimer le projet.</p>
      <button type="button" className="btn" disabled={busy || !project.access.own} onClick={() => setAsking(true)}>
        <Icon name="users" />
        Transférer le projet
      </button>
      {asking && (
        <Confirm
          title={`Transférer ${project.name}`}
          action="Transférer"
          disabled={!heir}
          onConfirm={transfer}
          onClose={() => setAsking(false)}
        >
          <p>
            Le nouveau responsable pourra tout faire sur le projet, y compris le supprimer. L'ancien reste dans l'équipe
            comme Gérant.
          </p>
          {heir ? (
            <Field label="Nouveau responsable" hint="Seule une personne de l'équipe peut le devenir.">
              {(field) => (
                <Choice {...field} value={heir.id} onChange={(event) => setChosen(event.target.value)}>
                  {heirs.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName} (@{person.username})
                    </option>
                  ))}
                </Choice>
              )}
            </Field>
          ) : (
            <p>Ajoute d'abord cette personne à l'équipe.</p>
          )}
        </Confirm>
      )}
    </section>
  );
}

function Danger({ details: { project }, service, busy, act }: Context) {
  const several = project.services.length > 1;
  const [asking, setAsking] = useState(false);
  const address = addressOf(service);
  const trash = async () => {
    setAsking(false);
    if (await act(() => trashProject(project.id))) navigate("/projets", true);
  };
  return (
    <section className="card risky" aria-labelledby="danger-title">
      <CardHead id="danger-title" title="Zone sensible" />
      <div className="between">
        <div>
          <strong>Supprimer le projet</strong>
          <p className="hint">Il reste {TRASH_DAYS} jours dans la corbeille.</p>
        </div>
        <button
          type="button"
          className="btn danger"
          disabled={busy || !project.access.remove}
          onClick={() => setAsking(true)}
        >
          <Icon name="trash" />
          Supprimer
        </button>
      </div>
      {asking && (
        <Confirm
          title={`Supprimer ${project.name} ?`}
          action="Mettre à la corbeille"
          danger
          onConfirm={trash}
          onClose={() => setAsking(false)}
        >
          <p>
            Il disparaît du site pour tout le monde. Tu peux le restaurer pendant {TRASH_DAYS} jours, puis il est effacé
            pour de bon.
            {address &&
              (several
                ? " Ses adresses restent bloquées pendant ce temps."
                : ` ${address} reste bloquée pendant ce temps.`)}
            {project.hosted &&
              project.host &&
              ` Il continue de tourner chez ${PROVIDERS[project.host.id]} jusqu'à ce qu'il soit effacé.`}
          </p>
        </Confirm>
      )}
    </section>
  );
}

export function Settings(context: Context) {
  const { details, settings, service, busy, act } = context;
  const { project } = details;
  return (
    <div className="cols">
      <div className="col">
        {/* La clé remet le formulaire à jour quand la fiche change, sans perdre une saisie pour autre chose. */}
        <General
          key={JSON.stringify([
            project.name,
            project.description,
            project.repository,
            settings.branch,
            service.folder,
            service.buildCommand,
            service.watch,
          ])}
          {...context}
        />
        {project.services.length === 1 && <Nature {...context} />}
        <ServicesLink {...context} />
        <Automations {...context} />
      </div>
      <div className="col">
        <HostCard {...context} />
        <IconCard {...context} />
        <Owner {...context} />
        <section className="card" aria-labelledby="visibility-title">
          <CardHead id="visibility-title" title="Visibilité" />
          <Switch
            label="Projet privé"
            hint="Seuls l'équipe et les administrateurs du site le voient."
            checked={project.private}
            disabled={busy || !project.access.own}
            onChange={(next) =>
              act(() => updateProject(project.id, { private: next }), next ? "Projet privé" : "Projet visible")
            }
          />
        </section>
        <Danger {...context} />
      </div>
    </div>
  );
}
