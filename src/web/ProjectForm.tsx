import type { FormEvent, ReactNode } from "react";
import {
  cleanRepository,
  cleanText,
  DESCRIPTION_MAX,
  KINDS,
  type Kind,
  NAME_MAX,
  subdomainProblem,
} from "../core/project-rules";
import type { Project, ProjectInput } from "./api";
import { DOMAIN, KIND_LABELS } from "./labels";
import { Field } from "./ui";

/** Saisie en cours : du texte, même vide, tant que rien n'est envoyé. */
export interface Draft {
  name: string;
  description: string;
  kind: Kind;
  repository: string;
  subdomain: string;
}

export const EMPTY_DRAFT: Draft = { name: "", description: "", kind: "site", repository: "", subdomain: "" };

export const toDraft = (project: Project): Draft => ({
  name: project.name,
  description: project.description,
  kind: project.kind,
  repository: project.repository ?? "",
  subdomain: project.subdomain ?? "",
});

/** Ce qui sera envoyé, sous la forme que le site attend. */
export const toInput = (draft: Draft): Omit<ProjectInput, "private"> => ({
  name: draft.name.trim(),
  description: draft.description.trim(),
  kind: draft.kind,
  repository: draft.repository.trim() ? cleanRepository(draft.repository) : null,
  subdomain: draft.subdomain || null,
});

export type Problems = Partial<Record<keyof Draft, string>>;

export function problemsOf(draft: Draft, projects: Project[], selfId?: string): Problems {
  const problems: Problems = {};
  if (cleanText(draft.name, 2, NAME_MAX) === null) problems.name = `Entre 2 et ${NAME_MAX} caractères.`;
  if (cleanText(draft.description, 0, DESCRIPTION_MAX) === null) {
    problems.description = `${DESCRIPTION_MAX} caractères au maximum, sur une seule ligne.`;
  }
  if (draft.repository.trim() && !cleanRepository(draft.repository)) {
    problems.repository = "Colle l'adresse du dépôt GitHub, ou écris compte/dépôt.";
  }
  const problem = draft.subdomain ? subdomainProblem(draft.subdomain) : null;
  if (problem === "invalid") {
    problems.subdomain = "De 3 à 32 lettres minuscules, chiffres ou tirets, sans tiret au début, à la fin ou doublé.";
  } else if (problem === "reserved") problems.subdomain = "Cette adresse est réservée par le Royaume.";
  else if (draft.subdomain && projects.some(({ id, subdomain }) => id !== selfId && subdomain === draft.subdomain)) {
    problems.subdomain = "Cette adresse est déjà prise.";
  }
  return problems;
}

export function ProjectForm(props: {
  draft: Draft;
  problems: Problems;
  /** Champs dont l'erreur s'affiche : on ne reproche rien avant la saisie. */
  touched: ReadonlySet<keyof Draft>;
  disabled: boolean;
  addressLocked?: boolean;
  onChange: (change: Partial<Draft>) => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { draft, disabled } = props;
  const error = (field: keyof Draft) => (props.touched.has(field) ? props.problems[field] : null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    props.onSubmit();
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="Nom" error={error("name")}>
        {(field) => (
          <input
            {...field}
            className="inp"
            value={draft.name}
            maxLength={NAME_MAX}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => props.onChange({ name: event.target.value })}
          />
        )}
      </Field>
      <Field label="Description" hint="Une phrase pour dire à quoi il sert." error={error("description")}>
        {(field) => (
          <input
            {...field}
            className="inp"
            value={draft.description}
            maxLength={DESCRIPTION_MAX}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => props.onChange({ description: event.target.value })}
          />
        )}
      </Field>
      <fieldset disabled={disabled}>
        <legend className="legend">Type</legend>
        <div className="roles">
          {KINDS.map((kind) => (
            <button
              type="button"
              className="opt"
              key={kind}
              aria-pressed={draft.kind === kind}
              onClick={() => props.onChange({ kind })}
            >
              <strong>{KIND_LABELS[kind].name}</strong>
              <span>{KIND_LABELS[kind].hint}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <Field
        label="Dépôt GitHub (facultatif)"
        hint="Visible seulement par l'équipe du projet."
        error={error("repository")}
      >
        {(field) => (
          <input
            {...field}
            className="inp mono"
            value={draft.repository}
            placeholder="compte/dépôt"
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => props.onChange({ repository: event.target.value })}
          />
        )}
      </Field>
      <Field
        label="Adresse (facultatif)"
        hint={
          props.addressLocked
            ? "Seuls un Gérant ou le propriétaire peuvent la changer."
            : "Réservée pour ce projet. Laisse vide s'il n'en a pas besoin, comme un bot."
        }
        error={error("subdomain")}
      >
        {(field) => (
          <div className="addon">
            <input
              {...field}
              className="inp mono"
              value={draft.subdomain}
              maxLength={32}
              disabled={disabled || props.addressLocked}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => props.onChange({ subdomain: event.target.value.toLowerCase().trim() })}
            />
            <span>.{DOMAIN}</span>
          </div>
        )}
      </Field>
      {props.children}
    </form>
  );
}
