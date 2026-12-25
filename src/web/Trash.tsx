import { useState } from "react";
import { TRASH_DAYS } from "../core/project-rules";
import { type Project, purgeProject, restoreProject } from "./api";
import { Confirm, Field } from "./ui";

export function TrashDelay({ project }: { project: Project }) {
  const days = Math.max(1, Math.ceil(((project.deletedAt ?? 0) - Date.now()) / 86_400_000 + TRASH_DAYS));
  return `Effacé dans ${days} jour${days > 1 ? "s" : ""}`;
}

/** Restaurer un projet de la corbeille, ou l'effacer en écrivant son nom. */
export function TrashActions({ project, onChanged }: { project: Project; onChanged: () => Promise<void> }) {
  const [purging, setPurging] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: () => Promise<unknown>) => {
    setPurging(false);
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="trash-actions">
      {error && (
        <span className="hint bad" role="alert">
          {error}
        </span>
      )}
      <button type="button" className="btn danger" disabled={busy} onClick={() => setPurging(true)}>
        Effacer
      </button>
      <button type="button" className="btn" disabled={busy} onClick={() => act(() => restoreProject(project.id))}>
        Restaurer
      </button>
      {purging && (
        <Confirm
          title={`Effacer ${project.name} pour de bon ?`}
          action="Effacer pour de bon"
          danger
          disabled={typed !== project.name}
          onConfirm={() => act(() => purgeProject(project.id, typed))}
          onClose={() => {
            setPurging(false);
            setTyped("");
          }}
        >
          <p>
            Sa fiche et son équipe disparaissent, et son adresse redevient libre. Personne ne pourra revenir en arrière.
          </p>
          <Field label={`Écris « ${project.name} » pour confirmer`}>
            {(field) => (
              <input
                {...field}
                className="inp"
                value={typed}
                autoComplete="off"
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
        </Confirm>
      )}
    </div>
  );
}
