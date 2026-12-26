import { useState } from "react";
import { DESCRIPTION_MAX, KINDS, MAX_SERVICES, NAME_MAX } from "../../core/project-rules";
import type { Project, Repository } from "../api";
import { HOSTS, type HostId, suggestHost } from "../deployment";
import { ICON_SCREEN, IconPicker, IconPreview } from "../IconPicker";
import { DOMAIN, KIND_LABELS } from "../labels";
import { BottomBar, usePhone, useTop } from "../phone";
import { InstallHelp, ScopeWarning, type useGithub } from "../Repository";
import { useScreen } from "../router";
import { normalize } from "../search";
import { newService, type ServiceDraft, typeLine } from "../services/draft";
import { ServiceRow } from "../services/ServiceRow";
import { SUBDOMAIN_MAX, suggestSubdomain } from "../subdomain";
import { CardHead, Empty, Field, Icon, Loading, Pill, Search, Switch, Tag } from "../ui";
import { chooseKind, type Draft, keptServices, type Problems } from "./draft";

/** L'écran d'un service, ouvert par-dessus son étape sur téléphone. */
export const SERVICE_SCREEN = "service";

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

function describe({ repository, detection }: Draft, item: Repository, reading: boolean): string {
  const base = `${item.private ? "Privé" : "Public"} · branche ${item.defaultBranch}`;
  if (repository?.id !== item.id) return base;
  if (reading) return "Lecture du dépôt…";
  if (!detection) return base;
  if (detection.programs.length > 1) return `${detection.programs.length} services trouvés`;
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
      {(ready || (!github && !error)) && (
        <>
          {github && <ScopeWarning github={github} />}
          <div className="para">
            <Search label="Chercher un dépôt" placeholder="Chercher un dépôt…" value={query} onChange={setQuery} />
          </div>
          {!github ? (
            <Loading />
          ) : found.length > 0 ? (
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
              {account && !account.complete && " Tu en as trop pour tous les afficher."}
            </p>
            <button type="button" className="btn sm ghost" disabled={busy || !github} onClick={connect}>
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

/** Remplace un service du projet en cours de création. */
const withService = ({ services }: Draft, key: string, change: Partial<ServiceDraft>) =>
  services.map((service) => (service.key === key ? { ...service, ...change } : service)) as Draft["services"];

/** Un service de plus, ajouté à la main. */
const withNewService = ({ services }: Draft, added: ServiceDraft): Draft["services"] => [...services, added];

function Hosts({ alwaysOn, suggested }: { alwaysOn: boolean; suggested: HostId | null }) {
  return (
    <ul className="opts" aria-labelledby="host-title">
      {HOSTS.map((host) => {
        const fits = host.always || !alwaysOn;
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
  );
}

export function KindStep({ draft, onChange }: StepProps) {
  const { detection, repository } = draft;
  const [service] = draft.services;
  const change = (next: Partial<ServiceDraft>) => onChange({ services: withService(draft, service.key, next) });
  return (
    <>
      <CardHead id="step-title" title="Quel genre de projet ?">
        {detection?.kind && (
          <span className="soft">
            Détecté dans <span className="mono">{repository?.name}</span> : {detection.stack.join(" · ")}
          </span>
        )}
      </CardHead>
      <div className="trio">
        {KINDS.map((kind) => (
          <button
            type="button"
            className="opt"
            key={kind}
            aria-pressed={service.kind === kind}
            onClick={() => change(chooseKind(kind, detection))}
          >
            <div className="between">
              <strong>{KIND_LABELS[kind].name}</strong>
              {detection?.kind === kind && <Pill tone="info">Détecté</Pill>}
            </div>
            <span>{KIND_HINTS[kind]}</span>
          </button>
        ))}
      </div>
      <div className="pair toggles">
        <Switch
          label="Adresse publique"
          hint={`Un sous-domaine en .${DOMAIN}, pour être ouvert ou appelé depuis Internet.`}
          checked={service.reachable}
          onChange={(reachable) => change({ reachable })}
        />
        <Switch
          label="Tourne en continu"
          hint="Un processus toujours allumé, et pas seulement quand quelqu'un l'appelle."
          checked={service.alwaysOn}
          onChange={(alwaysOn) => change({ alwaysOn })}
        />
      </div>
      <div className="below">
        <button
          type="button"
          className="btn sm ghost"
          onClick={() => onChange({ services: withNewService(draft, newService("", "bot")) })}
        >
          <Icon name="plus" />
          Ajouter un service
        </button>
      </div>
      <div className="section-head">
        <CardHead id="host-title" title="Où le faire tourner ?">
          {service.alwaysOn && (
            <span className="soft">Seuls les hébergeurs qui gardent un processus allumé conviennent.</span>
          )}
        </CardHead>
      </div>
      <Hosts
        alwaysOn={service.alwaysOn}
        suggested={detection ? suggestHost(detection.stack, service.alwaysOn) : null}
      />
    </>
  );
}

export function ServicesStep({ draft, problems, onChange }: StepProps) {
  const { detection, repository, services, skipped } = draft;
  const phone = usePhone();
  // Un service ajouté à la main n'a pas encore de nom : il s'ouvre tout seul.
  const local = useState<string | null>((services.find(({ name }) => !name) ?? services[0]).key);
  const [first] = useState(local[0]);
  const [screen, show, back] = useScreen(SERVICE_SCREEN);
  // Sur téléphone, le service ouvert est un écran : le bouton retour revient à la liste.
  const [wanted, setOpen] = phone ? [screen, (key: string | null) => (key ? show(key) : back())] : local;
  const open = services.some(({ key }) => key === wanted) ? wanted : null;
  const [choosing, setChoosing] = useState(false);
  const kept = keptServices(draft);
  const alwaysOn = kept.some((service) => service.alwaysOn);
  const suggested = suggestHost(detection?.stack ?? [], alwaysOn);
  const found = detection?.programs.length ?? 0;
  const change = (service: ServiceDraft, next: Partial<ServiceDraft>) => {
    const base = repository?.name.split("/")[1] ?? "";
    // L'adresse suit le nom d'un service ajouté à la main, tant qu'elle n'a pas été choisie.
    const suggest = (name: string) => (name.trim() ? suggestSubdomain(`${base}-${name}`) : "");
    const follows = next.name !== undefined && service.subdomain === suggest(service.name);
    onChange({
      services: withService(draft, service.key, {
        ...next,
        ...(follows && { subdomain: suggest(next.name ?? "") }),
      }),
    });
  };
  const add = () => {
    const service = newService("", "site");
    onChange({ services: withNewService(draft, service) });
    setOpen(service.key);
  };
  const rows = services.map((service) => {
    const known = problems.services[service.key];
    return (
      known && (
        <ServiceRow
          key={service.key}
          draft={service}
          problems={known}
          open={open === service.key}
          unfold={service.key !== first}
          hidden={open !== null}
          onToggle={() => setOpen(open === service.key ? null : service.key)}
          onChange={(next) => change(service, next)}
          check={{
            on: !skipped.includes(service.key),
            onChange: (on) =>
              onChange({
                skipped: on ? skipped.filter((key) => key !== service.key) : [...skipped, service.key],
              }),
          }}
        >
          {phone && (
            <BottomBar>
              <button type="button" className="btn pri" onClick={back}>
                Valider
              </button>
            </BottomBar>
          )}
        </ServiceRow>
      )
    );
  });
  // L'écran d'un service ne montre que lui.
  if (phone && open) return <ul className="services">{rows}</ul>;
  return (
    <>
      <CardHead id="step-title" title="Que veux-tu mettre en ligne ?">
        {found > 1 && (
          <span className="soft">
            {found} services trouvés dans <span className="mono">{repository?.name}</span>
          </span>
        )}
      </CardHead>
      <ul className={phone ? "services plist" : "services boxed"}>{rows}</ul>
      {phone ? (
        <div className="plist">
          <button type="button" className="prow" disabled={services.length >= MAX_SERVICES} onClick={add}>
            <Icon name="plus" />
            <strong className="t">Ajouter un service</strong>
          </button>
        </div>
      ) : (
        <div className="below">
          <button type="button" className="btn sm ghost" disabled={services.length >= MAX_SERVICES} onClick={add}>
            <Icon name="plus" />
            Ajouter un service
          </button>
        </div>
      )}
      <div className="section-head">
        <CardHead id="host-title" title="Hébergeur">
          <div className="flex wrap">
            <strong className={`host ${suggested}`}>{HOSTS.find(({ id }) => id === suggested)?.name}</strong>
            <Pill tone="info">Conseillé</Pill>
            <button type="button" className="btn sm" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
              {choosing ? "Fermer" : "Changer"}
            </button>
          </div>
        </CardHead>
        <p className="hint">Le même pour tous les services.</p>
      </div>
      {choosing && (
        <div className="below">
          <Hosts alwaysOn={alwaysOn} suggested={suggested} />
        </div>
      )}
    </>
  );
}

export function NameStep({ draft, problems, onChange }: StepProps) {
  const [service] = draft.services;
  const single = draft.services.length === 1;
  const change = (next: Partial<ServiceDraft>) => onChange({ services: withService(draft, service.key, next) });
  const phone = usePhone();
  const [choosing, choose, back] = useScreen(ICON_SCREEN);
  useTop(phone && choosing ? { title: "Icône", back: true } : null);
  const picker = (
    <IconPicker
      project={{ id: "", name: draft.name }}
      repository={draft.repository?.id ?? null}
      found={draft.icons}
      value={draft.icon}
      onChange={(icon) => onChange({ icon })}
    />
  );
  if (phone && choosing) {
    return (
      <>
        {picker}
        <BottomBar>
          <button type="button" className="btn pri" onClick={back}>
            Valider
          </button>
        </BottomBar>
      </>
    );
  }
  return (
    <>
      <CardHead id="step-title" title={single && service.reachable ? "Nom et adresse" : "Nom du projet"} />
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
        {phone ? (
          <div className="plist">
            <button type="button" className="prow" onClick={() => choose("1")}>
              <IconPreview choice={draft.icon} name={draft.name} />
              <strong className="t">Icône</strong>
              <Icon name="chevron" />
            </button>
          </div>
        ) : (
          <div>
            <p className="legend">Icône</p>
            {picker}
          </div>
        )}
        {!single ? null : service.reachable ? (
          <>
            <Field
              label="Sous-domaine"
              hint={<span className="hint ok">{`${service.subdomain}.${DOMAIN} est disponible.`}</span>}
              error={problems.services[service.key]?.subdomain}
            >
              {(field) => (
                <div className="addon">
                  <input
                    {...field}
                    className="inp mono"
                    value={service.subdomain}
                    maxLength={SUBDOMAIN_MAX}
                    placeholder="mon-projet"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    onChange={(event) => change({ subdomain: event.target.value.toLowerCase().trim() })}
                  />
                  <span>.{DOMAIN}</span>
                </div>
              )}
            </Field>
            <div>
              <button type="button" className="btn sm ghost" onClick={() => change({ reachable: false })}>
                Continuer sans adresse publique
              </button>
            </div>
          </>
        ) : (
          <div className="banner between wrap">
            <span>
              <strong>Pas d'adresse publique.</strong> Tu pourras en ajouter une plus tard dans l'onglet Domaines.
            </span>
            <button type="button" className="btn sm" onClick={() => change({ reachable: true })}>
              Ajouter une adresse
            </button>
          </div>
        )}
        <div className="toggles">
          <Switch
            label="Projet privé"
            hint="Seuls ton équipe et les administrateurs du site le voient."
            checked={draft.private}
            onChange={(next) => onChange({ private: next })}
          />
        </div>
      </div>
    </>
  );
}

export function RecapStep({ draft, owner }: StepProps & { owner: string }) {
  const kept = keptServices(draft);
  const addresses = kept.filter(({ reachable }) => reachable).map(({ subdomain }) => `${subdomain}.${DOMAIN}`);
  const several = draft.services.length > 1;
  const branch = draft.repository?.defaultBranch;
  return (
    <>
      <CardHead id="step-title" title="Tout est prêt" />
      <dl className="kv para sheet">
        <dt>Nom</dt>
        <dd>
          <strong>{draft.name.trim()}</strong>
        </dd>
        <dt>Dépôt</dt>
        <dd className="mono">{draft.repository?.name}</dd>
        <dt>{several ? "Services" : "Type"}</dt>
        <dd>
          {kept.map((service) => (
            <div key={service.key}>
              {several && <strong>{service.name.trim()} · </strong>}
              {typeLine(service)}
            </div>
          ))}
        </dd>
        <dt>Hébergeur</dt>
        <dd>
          <Tag>Sans hébergeur</Tag>
        </dd>
        <dt>{addresses.length > 1 ? "Adresses" : "Adresse"}</dt>
        <dd className={addresses.length > 0 ? "mono" : undefined}>
          {addresses.length > 0
            ? addresses.map((address) => <div key={address}>https://{address}</div>)
            : "Aucune, pas nécessaire"}
        </dd>
        <dt>Visibilité</dt>
        <dd>{draft.private ? "Privé" : "Visible par les membres"}</dd>
        <dt>Responsable</dt>
        <dd>{owner}</dd>
      </dl>
      <h3 className="legend">Ce qui va se passer</h3>
      <ol className="todo">
        <li>Création du projet dans le Royaume</li>
        <li>
          {addresses.length > 0
            ? `Réservation de ${addresses.join(", ")}`
            : "Aucune adresse : le projet n'en a pas besoin"}
        </li>
        <li>Premier build depuis la branche {branch}, une fois un hébergeur choisi</li>
        <li>Ensuite, chaque push sur {branch} redéploie tout seul</li>
      </ol>
    </>
  );
}
