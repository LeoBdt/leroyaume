import { useState } from "react";
import { MAX_SERVICES } from "../../core/project-rules";
import { addService, removeService, type Service, updateService } from "../api";
import { addressOf } from "../labels";
import { StatusDot, StatusPill } from "../ProjectCard";
import { BottomBar, usePhone } from "../phone";
import { navigate, useScreen } from "../router";
import {
  hasProblem,
  newService,
  ofService,
  type ServiceDraft,
  type ServiceProblems,
  serviceProblems,
  toServiceInput,
} from "../services/draft";
import { ServiceRow } from "../services/ServiceRow";
import { suggestSubdomain } from "../subdomain";
import { CardHead, Confirm, Icon, Pill } from "../ui";
import type { Context } from "./context";
import { usePower } from "./deploying";

type RowProps = Context & {
  open: boolean;
  hidden: boolean;
  onToggle: () => void;
  problemsOf: (draft: ServiceDraft) => ServiceProblems;
};

function Existing({ service, ...context }: RowProps & { service: Service }) {
  const { details, busy, act, open, hidden, onToggle, problemsOf, onService } = context;
  const { project } = details;
  const phone = usePhone();
  const initial = ofService(service, suggestSubdomain(`${project.name}-${service.name}`));
  const [draft, setDraft] = useState(initial);
  const [asking, setAsking] = useState<"release" | "remove" | null>(null);
  const [before, after] = [toServiceInput(initial), toServiceInput(draft)];
  const changed = Object.fromEntries(
    Object.entries(after).filter(([key, value]) => before[key as keyof typeof before] !== value),
  );
  const dirty = Object.keys(changed).length > 0;
  const problems = problemsOf(draft);
  const { edit, manage } = project.access;
  const address = addressOf(service);
  const save = () => {
    setAsking(null);
    act(() => updateService(project.id, service.id, changed), `${after.name} : réglages enregistrés`);
  };
  const remove = async () => {
    setAsking(null);
    const removed = await act(async () => {
      const { left } = await removeService(project.id, service.id, service.name);
      return left && "Retiré du site. Le compte n'est plus relié : supprime ce service aussi chez l'hébergeur.";
    }, `${service.name} n'est plus dans le projet`);
    // Sur téléphone, l'écran du service retiré rend la place à la liste.
    if (removed && phone) onToggle();
  };
  const saving = (
    <button
      type="button"
      className="btn pri"
      disabled={busy || !edit || !dirty || hasProblem(problems)}
      onClick={() => (address && after.subdomain === null ? setAsking("release") : save())}
    >
      Enregistrer
    </button>
  );
  const logs = () => {
    onService(service.id);
    navigate(`/projets/${project.id}/journaux`);
  };
  const power = usePower(project, [service]);
  const removable = !(busy || !manage || project.services.length === 1);
  return (
    <>
      <ServiceRow
        draft={draft}
        problems={problems}
        watching
        open={open}
        hidden={hidden}
        onToggle={onToggle}
        onChange={(change) => setDraft({ ...draft, ...change })}
        can={{ edit: edit && !busy, manage: manage && !busy }}
        tags={
          <>
            {!phone && <StatusPill project={{ host: project.host, services: [service] }} />}
            {dirty && !open && <Pill tone="info">Non enregistré</Pill>}
            {phone && <StatusDot project={{ host: project.host, services: [service] }} />}
          </>
        }
      >
        {phone ? (
          <>
            <div className="plist">
              <button type="button" className="prow" onClick={logs}>
                <Icon name="term" />
                <strong className="t">Journaux</strong>
                <Icon name="chevron" />
              </button>
              <button type="button" className="prow" disabled={!power.able} onClick={power.act}>
                <Icon name={power.icon} />
                <strong className="t">{power.label}</strong>
              </button>
              <button type="button" className="prow danger" disabled={!removable} onClick={() => setAsking("remove")}>
                <Icon name="trash" />
                <strong className="t">Retirer du projet</strong>
              </button>
            </div>
            <BottomBar>{saving}</BottomBar>
          </>
        ) : (
          <div className="between wrap">
            {saving}
            <div className="flex wrap">
              <button type="button" className="btn" onClick={logs}>
                <Icon name="term" />
                Journaux
              </button>
              <button type="button" className="btn" disabled={!power.able} onClick={power.act}>
                <Icon name={power.icon} />
                {power.label}
              </button>
              <button type="button" className="btn danger" disabled={!removable} onClick={() => setAsking("remove")}>
                <Icon name="trash" />
                Retirer du projet
              </button>
            </div>
          </div>
        )}
      </ServiceRow>
      {asking === "release" && (
        <Confirm
          title={`Retirer ${address} ?`}
          action="Retirer"
          danger
          onConfirm={save}
          onClose={() => setAsking(null)}
        >
          <p>L'adresse cessera de répondre et redeviendra disponible pour un autre projet.</p>
        </Confirm>
      )}
      {asking === "remove" && (
        <Confirm
          title={`Retirer ${service.name} de ${project.name} ?`}
          action="Retirer"
          danger
          onConfirm={remove}
          onClose={() => setAsking(null)}
        >
          <p>
            Ses réglages sont effacés{address && ` et ${address} redevient disponible`}. Les autres services et ton
            dépôt ne changent pas.
            {(service.status || service.url) && " Il est aussi supprimé chez l'hébergeur, avec ses variables."}
          </p>
        </Confirm>
      )}
    </>
  );
}

function Added({ onDone, unfold, ...context }: RowProps & { unfold: boolean; onDone: () => void }) {
  const { details, busy, act, problemsOf } = context;
  const { project } = details;
  const phone = usePhone();
  const [draft, setDraft] = useState(() => newService("", "site"));
  const problems = problemsOf(draft);
  const change = (next: Partial<ServiceDraft>) => {
    const merged = { ...draft, ...next };
    // L'adresse suit le nom tant qu'elle n'a pas été choisie.
    const follows = next.name !== undefined && draft.subdomain === suggestFor(project.name, draft.name);
    setDraft(follows ? { ...merged, subdomain: suggestFor(project.name, merged.name) } : merged);
  };
  const add = async () => {
    if (await act(() => addService(project.id, toServiceInput(draft)), `${draft.name.trim()} ajouté`)) onDone();
  };
  const adding = (
    <button type="button" className="btn pri" disabled={busy || hasProblem(problems)} onClick={add}>
      Ajouter
    </button>
  );
  return (
    <ServiceRow
      draft={draft}
      problems={draft.name ? problems : { ...problems, name: null, subdomain: null }}
      open
      unfold={unfold}
      onToggle={onDone}
      onChange={change}
    >
      {phone ? (
        <BottomBar>{adding}</BottomBar>
      ) : (
        <div className="flex">
          {adding}
          <button type="button" className="btn ghost" onClick={onDone}>
            Annuler
          </button>
        </div>
      )}
    </ServiceRow>
  );
}

const suggestFor = (project: string, name: string) => (name.trim() ? suggestSubdomain(`${project}-${name}`) : "");

const NEW = "nouveau";

export function Services(context: Context) {
  const { details, projects, busy } = context;
  const { project } = details;
  const phone = usePhone();
  // Avec un seul service, on arrive ici pour en ajouter un.
  const alone = project.services.length === 1;
  const local = useState<string | null>(alone ? NEW : null);
  const [screen, show, back] = useScreen("service");
  // Sur téléphone, le service ouvert est un écran : le bouton retour revient à la liste.
  const [open, setOpen] = phone ? [screen, (key: string | null) => (key ? show(key) : back())] : local;
  const siblings = project.services.map((service) => ofService(service, ""));
  const adding = open === NEW && project.access.manage;
  const shown = adding || project.services.some(({ id }) => id === open) ? open : null;
  const row = (key: string) => ({
    ...context,
    open: shown === key,
    hidden: shown !== null,
    onToggle: () => setOpen(open === key ? null : key),
    problemsOf: (draft: ServiceDraft) => serviceProblems(draft, siblings, projects),
  });
  const full = busy || !project.access.manage || open === NEW || project.services.length >= MAX_SERVICES;
  const rows = (
    <>
      {project.services.map((service) => (
        <Existing key={JSON.stringify(service)} {...row(service.id)} service={service} />
      ))}
      {adding && <Added {...row(NEW)} unfold={!alone} onDone={() => setOpen(null)} />}
    </>
  );
  if (phone) {
    return (
      <>
        <ul className={shown ? "services" : "services plist"} aria-label="Services">
          {rows}
        </ul>
        {!shown && (
          <div className="plist">
            <button type="button" className="prow" disabled={full} onClick={() => setOpen(NEW)}>
              <Icon name="plus" />
              <strong className="t">Ajouter un service</strong>
            </button>
          </div>
        )}
      </>
    );
  }
  return (
    <section className="card flush" aria-labelledby="services-title">
      <CardHead id="services-title" title="Services">
        <button type="button" className="btn sm" disabled={full} onClick={() => setOpen(NEW)}>
          <Icon name="plus" />
          Ajouter un service
        </button>
      </CardHead>
      <ul className="services">{rows}</ul>
    </section>
  );
}
