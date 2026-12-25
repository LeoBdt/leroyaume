import { type ReactNode, useId } from "react";
import { BUILD_COMMAND_MAX, KINDS, SERVICE_NAME_MAX } from "../../core/project-rules";
import { DOMAIN, KIND_LABELS } from "../labels";
import { SUBDOMAIN_MAX } from "../subdomain";
import { Field, Pill, Segments, Switch, Tag } from "../ui";
import { hasProblem, ofKind, runsLine, type ServiceDraft, type ServiceProblems } from "./draft";

/** Un service dans une liste. Une seule ligne est ouverte à la fois : c'est la liste qui décide laquelle. */
export function ServiceRow(props: {
  draft: ServiceDraft;
  problems: ServiceProblems;
  open: boolean;
  onToggle: () => void;
  onChange: (change: Partial<ServiceDraft>) => void;
  /** Ce que la personne peut changer : nom et type, puis tout le reste. */
  can?: { edit: boolean; manage: boolean };
  /** Case à cocher, pour choisir les services à mettre en ligne. */
  check?: { on: boolean; onChange: (on: boolean) => void };
  tags?: ReactNode;
  children?: ReactNode;
}) {
  const { draft, problems, open, onChange, check, can = { edit: true, manage: true } } = props;
  const body = useId();
  const code = { className: "inp mono", autoComplete: "off", autoCapitalize: "none", spellCheck: false };
  const title = draft.name.trim() || "Nouveau service";
  return (
    <li className={open ? "service open" : "service"}>
      <div className="service-head">
        {check && (
          <input
            type="checkbox"
            className="check"
            aria-label={`Mettre ${title} en ligne`}
            checked={check.on}
            onChange={(event) => check.onChange(event.target.checked)}
          />
        )}
        <button type="button" aria-expanded={open} aria-controls={body} onClick={props.onToggle}>
          <span className="t">
            <span className="flex wrap">
              <strong>{title}</strong>
              <Tag>{KIND_LABELS[draft.kind].name}</Tag>
              {props.tags}
              {!open && check?.on !== false && hasProblem(problems) && <Pill tone="bad">À corriger</Pill>}
            </span>
            <small>
              {draft.reachable ? `${draft.subdomain || "…"}.${DOMAIN}` : "sans adresse"} · {runsLine(draft.alwaysOn)}
            </small>
          </span>
          <span className="toggle">{open ? "Fermer" : "Régler"}</span>
        </button>
      </div>
      {open && (
        <div className="service-body" id={body}>
          <div className="between">
            <strong>Type</strong>
            <Segments
              label={`Type de ${title}`}
              value={draft.kind}
              disabled={!can.edit}
              options={KINDS.map((kind) => [kind, KIND_LABELS[kind].name] as const)}
              onChange={(kind) => kind !== draft.kind && onChange(ofKind(kind))}
            />
          </div>
          <div className="pair">
            <Switch
              label="Adresse publique"
              hint="Pour l'ouvrir ou l'appeler depuis Internet."
              checked={draft.reachable}
              disabled={!can.manage}
              onChange={(reachable) => onChange({ reachable })}
            />
            <Switch
              label="Tourne en continu"
              hint="Reste allumé, même sans visite."
              checked={draft.alwaysOn}
              disabled={!can.manage}
              onChange={(alwaysOn) => onChange({ alwaysOn })}
            />
          </div>
          <div className="pair">
            <Field label="Nom" error={problems.name}>
              {(field) => (
                <input
                  {...field}
                  className="inp"
                  autoComplete="off"
                  maxLength={SERVICE_NAME_MAX}
                  value={draft.name}
                  disabled={!can.edit}
                  onChange={(event) => onChange({ name: event.target.value })}
                />
              )}
            </Field>
            {draft.reachable && (
              <Field label="Sous-domaine" error={problems.subdomain}>
                {(field) => (
                  <div className="addon">
                    <input
                      {...field}
                      {...code}
                      maxLength={SUBDOMAIN_MAX}
                      placeholder="mon-service"
                      value={draft.subdomain}
                      disabled={!can.manage}
                      onChange={(event) => onChange({ subdomain: event.target.value.toLowerCase().trim() })}
                    />
                    <span>.{DOMAIN}</span>
                  </div>
                )}
              </Field>
            )}
          </div>
          <div className="pair">
            <Field label="Dossier" error={problems.folder}>
              {(field) => (
                <input
                  {...field}
                  {...code}
                  placeholder="racine du dépôt"
                  value={draft.folder}
                  disabled={!can.manage}
                  onChange={(event) => onChange({ folder: event.target.value })}
                />
              )}
            </Field>
            <Field label="Commande de build ou Dockerfile" error={problems.buildCommand}>
              {(field) => (
                <input
                  {...field}
                  {...code}
                  maxLength={BUILD_COMMAND_MAX}
                  placeholder="détecté automatiquement"
                  value={draft.buildCommand}
                  disabled={!can.manage}
                  onChange={(event) => onChange({ buildCommand: event.target.value })}
                />
              )}
            </Field>
          </div>
          {props.children}
        </div>
      )}
    </li>
  );
}
