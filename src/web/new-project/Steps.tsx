import { useState } from "react";
import { DESCRIPTION_MAX, KINDS, NAME_MAX } from "../../core/project-rules";
import type { Project, Repository } from "../api";
import { HOSTS, suggestHost } from "../deployment";
import { DOMAIN, KIND_LABELS } from "../labels";
import { InstallHelp, ScopeWarning, type useGithub } from "../Repository";
import { normalize } from "../search";
import { SUBDOMAIN_MAX } from "../subdomain";
import { CardHead, Empty, Field, Icon, Pill, Search, Switch, Tag } from "../ui";
import { chooseKind, type Draft, type Problems } from "./draft";

export interface StepProps {
  draft: Draft;
  problems: Problems;
  /** Le dépôt choisi est en cours de lecture. */
  reading: boolean;
  onChange: (change: Partial<Draft>) => void;
}

const LIKE = { site: "un site", api: "une API", bot: "un bot" };
const KIND_HINTS = {
  site: "Des pages qu'on ouvre dans un navigateur. Démarre à la demande.",
  api: "Un service appelé par d'autres programmes. Tourne en continu.",
  bot: "Un programme connecté à Discord. Tourne en continu, sans adresse.",
};

export const typeLine = (draft: Draft) =>
  `${KIND_LABELS[draft.kind].name} · ${draft.alwaysOn ? "tourne en continu" : "démarre à la demande"}`;

function describe({ repository, detection }: Draft, item: Repository, reading: boolean): string {
  const base = `${item.private ? "Privé" : "Public"} · branche ${item.defaultBranch}`;
  if (repository?.id !== item.id) return base;
  if (reading) return "Lecture du dépôt…";
  if (!detection) return base;
  if (detection.programs.length > 0) return `${detection.programs.length} programmes trouvés`;
  const like = detection.kind ? `ressemble à ${LIKE[detection.kind]}` : "type non reconnu";
  return [...detection.stack, like].join(" · ");
}

export function RepositoryStep({
  draft,
  reading,
  projects,
  source,
  onPick,
}: StepProps & {
  projects: Project[];
  source: ReturnType<typeof useGithub>;
  onPick: (repository: Repository) => void;
}) {
  const { github, error, busy, connect } = source;
  const [query, setQuery] = useState("");
  const [helping, setHelping] = useState(false);
  const account = github?.account;
  const ready = account && !account.expired;
  const wanted = normalize(query.trim());
  const found = (github?.repositories ?? []).filter(({ name }) => normalize(name).includes(wanted));
  const used = new Set(projects.map((project) => project.repository));

  return (
    <>
      <CardHead id="step-title" title="Quel dépôt veux-tu mettre en ligne ?">
        {ready && (
          <button type="button" className="btn sm ghost" onClick={() => setHelping(true)}>
            Mon dépôt n'apparaît pas
          </button>
        )}
      </CardHead>
      {error && (
        <p className="banner bad" role="alert">
          {error}
        </p>
      )}
      {github && !ready && (
        <Empty icon="git" title={account ? "Ta liste de dépôts a plus de 24 heures" : "GitHub n'est pas relié"}>
          {account ? "Actualise-la pour choisir un dépôt." : "Relie ton compte pour choisir un dépôt."}
          <button type="button" className="btn pri" disabled={busy} onClick={connect}>
            <Icon name={account ? "refresh" : "git"} />
            {account ? "Actualiser la liste" : "Relier GitHub"}
          </button>
        </Empty>
      )}
      {github && ready && (
        <>
          <ScopeWarning github={github} />
          <div className="para">
            <Search label="Chercher un dépôt" placeholder="Chercher un dépôt…" value={query} onChange={setQuery} />
          </div>
          {found.length > 0 ? (
            <div className="opts repos">
              {found.map((item) => {
                const chosen = draft.repository?.id === item.id;
                return (
                  <button
                    type="button"
                    className="opt"
                    key={item.id}
                    aria-pressed={chosen}
                    disabled={used.has(item.name)}
                    onClick={() => !chosen && onPick(item)}
                  >
                    <div className="between">
                      <strong className="mono repo">
                        <Icon name="git" />
                        {item.name}
                      </strong>
                      {used.has(item.name) ? <Tag>déjà inscrit</Tag> : chosen && <Icon name="check" />}
                    </div>
                    <span>{describe(draft, item, reading)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <Empty icon="search" title="Aucun dépôt trouvé">
              Vérifie l'orthographe, ou installe l'application GitHub sur ce dépôt.
              <button type="button" className="btn" onClick={() => setHelping(true)}>
                Comment faire
              </button>
            </Empty>
          )}
          <div className="between wrap below">
            <p className="hint">
              Seuls les dépôts où l'application GitHub du Royaume est installée apparaissent ici.
              {!account.complete && " Tu en as trop pour tous les afficher."}
            </p>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={connect}>
              <Icon name="refresh" />
              Actualiser la liste
            </button>
          </div>
        </>
      )}
      {helping && github && <InstallHelp url={github.installUrl} onClose={() => setHelping(false)} />}
    </>
  );
}

export function KindStep({ draft, onChange }: StepProps) {
  const { detection, repository } = draft;
  const suggested = detection ? suggestHost(detection.stack, draft.alwaysOn) : null;
  return (
    <>
      <CardHead id="step-title" title="Quel genre de projet ?">
        {detection?.kind && detection.programs.length === 0 && (
          <span className="soft">
            Détecté dans <span className="mono">{repository?.name}</span> : {detection.stack.join(" · ")}
          </span>
        )}
      </CardHead>
      {detection && detection.programs.length > 0 && (
        <p className="banner">
          Ce dépôt contient {detection.programs.length} programmes :{" "}
          {detection.programs.map(({ folder, kind }) => `${folder} (${KIND_LABELS[kind].name})`).join(", ")}. Choisis le
          type de celui à mettre en ligne.
        </p>
      )}
      <div className="trio">
        {KINDS.map((kind) => (
          <button
            type="button"
            className="opt"
            key={kind}
            aria-pressed={draft.kind === kind}
            onClick={() => onChange(chooseKind(kind, detection))}
          >
            <div className="between">
              <strong>{KIND_LABELS[kind].name}</strong>
              {detection?.kind === kind && <Pill tone="info">Détecté</Pill>}
            </div>
            <span>{KIND_HINTS[kind]}</span>
          </button>
        ))}
      </div>
      <div className="pair">
        <Switch
          label="Adresse publique"
          hint={`Un sous-domaine en .${DOMAIN}, pour être ouvert ou appelé depuis Internet.`}
          checked={draft.reachable}
          onChange={(reachable) => onChange({ reachable })}
        />
        <Switch
          label="Tourne en continu"
          hint="Un processus toujours allumé, et pas seulement quand quelqu'un l'appelle."
          checked={draft.alwaysOn}
          onChange={(alwaysOn) => onChange({ alwaysOn })}
        />
      </div>
      <div className="section-head">
        <CardHead id="host-title" title="Où le faire tourner ?">
          {draft.alwaysOn && (
            <span className="soft">Seuls les hébergeurs qui gardent un processus allumé conviennent.</span>
          )}
        </CardHead>
      </div>
      <ul className="opts" aria-labelledby="host-title">
        {HOSTS.map((host) => {
          const fits = host.always || !draft.alwaysOn;
          return (
            <li className="opt still" key={host.id}>
              <div className="between">
                <strong className={`host ${host.id}`}>{host.name}</strong>
                <div className="flex">
                  {fits && suggested === host.id && <Pill tone="info">Conseillé pour ce dépôt</Pill>}
                  <Pill tone="off">{fits ? "Non connecté" : "Incompatible"}</Pill>
                </div>
              </div>
              <span>
                {host.kind}.{!fits && " Ne garde pas de processus allumé en continu."}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function NameStep({ draft, problems, onChange }: StepProps) {
  return (
    <>
      <CardHead id="step-title" title={draft.reachable ? "Nom et adresse" : "Nom du projet"} />
      <div className="stack">
        <Field label="Nom du projet" hint="Tel qu'il apparaîtra dans la liste des projets." error={problems.name}>
          {(field) => (
            <input
              {...field}
              className="inp"
              value={draft.name}
              maxLength={NAME_MAX}
              autoComplete="off"
              onChange={(event) => onChange({ name: event.target.value })}
            />
          )}
        </Field>
        <Field label="Description (facultatif)" error={problems.description}>
          {(field) => (
            <input
              {...field}
              className="inp"
              value={draft.description}
              maxLength={DESCRIPTION_MAX}
              placeholder="Une phrase pour les autres membres"
              autoComplete="off"
              onChange={(event) => onChange({ description: event.target.value })}
            />
          )}
        </Field>
        {draft.reachable ? (
          <>
            <Field
              label="Sous-domaine"
              hint={<span className="hint ok">{`${draft.subdomain}.${DOMAIN} est disponible.`}</span>}
              error={problems.subdomain}
            >
              {(field) => (
                <div className="addon">
                  <input
                    {...field}
                    className="inp mono"
                    value={draft.subdomain}
                    maxLength={SUBDOMAIN_MAX}
                    placeholder="mon-projet"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(event) => onChange({ subdomain: event.target.value.toLowerCase().trim() })}
                  />
                  <span>.{DOMAIN}</span>
                </div>
              )}
            </Field>
            <div>
              <button type="button" className="btn sm ghost" onClick={() => onChange({ reachable: false })}>
                Continuer sans adresse publique
              </button>
            </div>
          </>
        ) : (
          <div className="banner between wrap">
            <span>
              <strong>Pas d'adresse publique.</strong> Tu pourras en ajouter une plus tard dans l'onglet Domaines.
            </span>
            <button type="button" className="btn sm" onClick={() => onChange({ reachable: true })}>
              Ajouter une adresse
            </button>
          </div>
        )}
        <Switch
          label="Projet privé"
          hint="Seuls ton équipe et les administrateurs du site le voient."
          checked={draft.private}
          onChange={(next) => onChange({ private: next })}
        />
      </div>
    </>
  );
}

export function RecapStep({ draft, owner }: StepProps & { owner: string }) {
  const address = draft.reachable ? `${draft.subdomain}.${DOMAIN}` : null;
  const branch = draft.repository?.defaultBranch;
  return (
    <>
      <CardHead id="step-title" title="Tout est prêt" />
      <dl className="kv para">
        <dt>Nom</dt>
        <dd>
          <strong>{draft.name.trim()}</strong>
        </dd>
        <dt>Dépôt</dt>
        <dd className="mono">{draft.repository?.name}</dd>
        <dt>Type</dt>
        <dd>{typeLine(draft)}</dd>
        <dt>Hébergeur</dt>
        <dd>
          <Tag>Sans hébergeur</Tag>
        </dd>
        <dt>Adresse</dt>
        <dd className={address ? "mono" : undefined}>{address ? `https://${address}` : "Aucune, pas nécessaire"}</dd>
        <dt>Visibilité</dt>
        <dd>{draft.private ? "Privé" : "Visible par les membres"}</dd>
        <dt>Responsable</dt>
        <dd>{owner}</dd>
      </dl>
      <h3 className="legend">Ce qui va se passer</h3>
      <ol className="todo">
        <li>Création du projet dans le Royaume</li>
        <li>{address ? `Réservation de ${address}` : "Aucune adresse : le projet n'en a pas besoin"}</li>
        <li>Premier build depuis la branche {branch}, une fois un hébergeur choisi</li>
        <li>Ensuite, chaque push sur {branch} redéploie tout seul</li>
      </ol>
    </>
  );
}
