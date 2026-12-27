import { type ReactNode, useId } from "react";
import { BUILD_COMMAND_MAX, KINDS, SERVICE_NAME_MAX } from "../../core/project-rules";
import { DOMAIN, KIND_LABELS } from "../labels";
import { usePhone, useTop } from "../phone";
import { SUBDOMAIN_MAX } from "../subdomain";
import { Field, Fold, Icon, Pill, Segments, Switch, Tag } from "../ui";
import { hasProblem, ofKind, type ServiceDraft, type ServiceProblems } from "./draft";

/**
 * Un service dans une liste. Une seule ligne est ouverte à la fois : c'est la liste qui décide laquelle.
 * Sur téléphone, le service ouvert prend tout l'écran, et la liste lui laisse la place.
 */
export function ServiceRow(props: {
  draft: ServiceDraft;
  problems: ServiceProblems;
  open: boolean;
  /** La ligne vient d'être ajoutée à la liste : elle se déplie en arrivant. */
  unfold?: boolean;
  /** Sur téléphone, un autre service occupe l'écran. */
  hidden?: boolean;
  onToggle: () => void;
  onChange: (change: Partial<ServiceDraft>) => void;
  /** Ce que la personne peut changer : nom et type, puis tout le reste. */
  can?: { edit: boolean; manage: boolean };
  /** Case à cocher, pour choisir les services à mettre en ligne. */
  check?: { on: boolean; onChange: (on: boolean) => void };
  /** Le service existe déjà : ce qui le redéploie se règle aussi. */
  watching?: boolean;
  tags?: ReactNode;
  children?: ReactNode;
}) {
  const { draft, problems, open, onChange, check, can = { edit: true, manage: true } } = props;
  const body = useId();
  const phone = usePhone();
  const code = { className: "inp mono", autoComplete: "off", autoCapitalize: "none", spellCheck: false };
  const title = draft.name.trim() || "Nouveau service";
  useTop(phone && open ? { title, back: true } : null);

  const kind = (
    <Segments
      label={`Type de ${title}`}
      value={draft.kind}
      disabled={!can.edit}
      options={KINDS.map((name) => [name, KIND_LABELS[name].name] as const)}
      onChange={(next) => next !== draft.kind && onChange(ofKind(next))}
    />
  );
  const reachable = (
    <Switch
      label="Adresse publique"
      hint={phone ? null : "Pour l'ouvrir ou l'appeler depuis Internet."}
      checked={draft.reachable}
      disabled={!can.manage}
      onChange={(next) => onChange({ reachable: next })}
    />
  );
  const name = (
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
  );
  const subdomain = draft.reachable && (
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
  );
  const folder = (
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
  );
  const build = (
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
  );
  const watch = props.watching && (
    <Field
      label="Dossiers surveillés"
      hint="Un push qui n'y touche pas ne redéploie pas ce service."
      error={problems.watch}
    >
      {(field) => (
        <input
          {...field}
          {...code}
          placeholder="tout le dépôt"
          value={draft.watch}
          disabled={!can.manage}
          onChange={(event) => onChange({ watch: event.target.value })}
        />
      )}
    </Field>
  );
  const address = draft.reachable ? `${draft.subdomain || "…"}.${DOMAIN}` : "sans adresse";
  const wrong = !open && check?.on !== false && hasProblem(problems) && <Pill tone="bad">À corriger</Pill>;
  const checkbox = check && (
    <input
      type="checkbox"
      className="check"
      aria-label={`Mettre ${title} en ligne`}
      checked={check.on}
      onChange={(event) => check.onChange(event.target.checked)}
    />
  );

  if (phone && open) {
    return (
      <li className="screen">
        {kind}
        <div className="plist">
          <div className="prow">{reachable}</div>
          {subdomain && <div className="prow">{subdomain}</div>}
        </div>
        <div className="plist">
          <div className="prow">{name}</div>
          <div className="prow">{folder}</div>
          <div className="prow">{build}</div>
          {watch && <div className="prow">{watch}</div>}
        </div>
        {props.children}
      </li>
    );
  }
  if (phone) {
    return props.hidden ? null : (
      <li className="service-line">
        {checkbox}
        <button type="button" className="prow" onClick={props.onToggle}>
          <span className="t">
            <strong>{title}</strong>
            <small className="trunc">
              {KIND_LABELS[draft.kind].name}, {address}
            </small>
          </span>
          {props.tags}
          {wrong}
          <Icon name="chevron" />
        </button>
      </li>
    );
  }

  return (
    <li className={open ? "service open" : "service"}>
      <div className="service-head">
        {checkbox}
        <button type="button" aria-expanded={open} aria-controls={body} onClick={props.onToggle}>
          <span className="t">
            <span className="flex wrap">
              <strong>{title}</strong>
              <Tag>{KIND_LABELS[draft.kind].name}</Tag>
              {props.tags}
              {wrong}
            </span>
            <small>{address}</small>
          </span>
          <span className="toggle">{open ? "Fermer" : "Régler"}</span>
        </button>
      </div>
      <Fold open={open} unfold={props.unfold ?? false} className="service-body" id={body}>
        <div className="between">
          <strong>Type</strong>
          {kind}
        </div>
        {reachable}
        <div className="pair">
          {name}
          {subdomain}
        </div>
        <div className="pair">
          {folder}
          {build}
        </div>
        {watch}
        {props.children}
      </Fold>
    </li>
  );
}
