import { useState } from "react";
import { MAX_SERVICES } from "../../core/project-rules";
import { addService, removeService, type Service, updateService } from "../api";
import { addressOf } from "../labels";
import { StatusPill } from "../ProjectCard";
import { navigate } from "../router";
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

type RowProps = Context & { open: boolean; onToggle: () => void; problemsOf: (draft: ServiceDraft) => ServiceProblems };

function Existing({ service, ...context }: RowProps & { service: Service }) {
  const { details, busy, act, open, onToggle, problemsOf, onService } = context;
  const { project } = details;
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
  const remove = () => {
    setAsking(null);
    act(() => removeService(project.id, service.id, service.name), `${service.name} n'est plus dans le projet`);
  };
  return (
    <>
      <ServiceRow
        draft={draft}
        problems={problems}
        open={open}
        onToggle={onToggle}
        onChange={(change) => setDraft({ ...draft, ...change })}
        can={{ edit: edit && !busy, manage: manage && !busy }}
        tags={
          <>
            <StatusPill project={project} />
            {dirty && !open && <Pill tone="info">Non enregistré</Pill>}
          </>
        }
      >
        <div className="between wrap">
          <button
            type="button"
            className="btn pri"
            disabled={busy || !edit || !dirty || hasProblem(problems)}
            onClick={() => (address && after.subdomain === null ? setAsking("release") : save())}
          >
            Enregistrer
          </button>
          <div className="flex wrap">
            <button
              type="button"
              className="btn"
              onClick={() => {
                onService(service.id);
                navigate(`/projets/${project.id}/journaux`);
              }}
            >
              <Icon name="term" />
              Journaux
            </button>
            <button type="button" className="btn" disabled>
              <Icon name="pause" />
              Arrêter
            </button>
            <button
              type="button"
              className="btn danger"
              disabled={busy || !manage || project.services.length === 1}
              onClick={() => setAsking("remove")}
            >
              <Icon name="trash" />
              Retirer du projet
            </button>
          </div>
        </div>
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
          </p>
        </Confirm>
      )}
    </>
  );
}

function Added({ onDone, ...context }: RowProps & { onDone: () => void }) {
  const { details, busy, act, problemsOf } = context;
  const { project } = details;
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
  return (
    <ServiceRow
      draft={draft}
      problems={draft.name ? problems : { ...problems, name: null, subdomain: null }}
      open
      onToggle={onDone}
      onChange={change}
    >
      <div className="flex">
        <button type="button" className="btn pri" disabled={busy || hasProblem(problems)} onClick={add}>
          Ajouter
        </button>
        <button type="button" className="btn ghost" onClick={onDone}>
          Annuler
        </button>
      </div>
    </ServiceRow>
  );
}

const suggestFor = (project: string, name: string) => (name.trim() ? suggestSubdomain(`${project}-${name}`) : "");

const NEW = "nouveau";

export function Services(context: Context) {
  const { details, projects, busy } = context;
  const { project } = details;
  // Avec un seul service, on arrive ici pour en ajouter un.
  const [open, setOpen] = useState<string | null>(project.services.length === 1 ? NEW : null);
  const siblings = project.services.map((service) => ofService(service, ""));
  const row = (key: string) => ({
    ...context,
    open: open === key,
    onToggle: () => setOpen(open === key ? null : key),
    problemsOf: (draft: ServiceDraft) => serviceProblems(draft, siblings, projects),
  });
  return (
    <section className="card flush" aria-labelledby="services-title">
      <CardHead id="services-title" title="Services">
        <button
          type="button"
          className="btn sm"
          disabled={busy || !project.access.manage || open === NEW || project.services.length >= MAX_SERVICES}
          onClick={() => setOpen(NEW)}
        >
          <Icon name="plus" />
          Ajouter un service
        </button>
      </CardHead>
      <ul className="services">
        {project.services.map((service) => (
          <Existing key={JSON.stringify(service)} {...row(service.id)} service={service} />
        ))}
        {open === NEW && project.access.manage && <Added {...row(NEW)} onDone={() => setOpen(null)} />}
      </ul>
    </section>
  );
}
