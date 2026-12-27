import { type FormEvent, useCallback, useEffect, useState } from "react";
import { VARIABLE_MAX, variableProblem } from "../../core/variable-rules";
import type { Variables as Known } from "../../core/variables";
import { fetchVariables, type Project, removeVariable, type Service, setVariable } from "../api";
import { PROVIDERS } from "../deployment";
import { formatAgo } from "../labels";
import { BottomBar, usePhone } from "../phone";
import { CardHead, Confirm, Empty, Field, Icon, Loading, Modal, Tag } from "../ui";
import type { Context } from "./context";
import { useDeployingContext } from "./deploying";

/** Les noms sont lus chez l'hébergeur. Une valeur part d'ici et n'y revient jamais. */

function Editor(props: {
  project: Project;
  service: Service;
  /** La variable à remplacer. `null` : une nouvelle. */
  replaced: string | null;
  taken: string[];
  onDone: (name: string) => void;
  onClose: () => void;
}) {
  const { project, service, replaced, taken, onDone, onClose } = props;
  const [typed, setTyped] = useState("");
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = replaced ?? typed.trim();
  const problem = replaced
    ? null
    : taken.includes(name)
      ? "Cette variable existe déjà : remplace-la depuis la liste."
      : variableProblem(name);
  // Un retour à la ligne final vient presque toujours du copier-coller, et casse une clé.
  const sent = value.replace(/[\r\n]+$/, "");
  const long = sent.length > VARIABLE_MAX;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (problem || !sent || long || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setVariable(project.id, service.id, name, sent);
      onDone(name);
    } catch (failure) {
      // La fenêtre reste ouverte : la valeur n'est pas à retrouver une deuxième fois.
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Modal title={replaced ? `Remplacer ${replaced}` : "Ajouter une variable"} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        {error && (
          <p className="banner bad" role="alert">
            {error}
          </p>
        )}
        {!replaced && (
          <Field label="Nom" error={typed && problem}>
            {(field) => (
              <input
                {...field}
                className="inp mono"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="CLE_API"
                maxLength={100}
                value={typed}
                disabled={busy}
                onChange={(event) => setTyped(event.target.value)}
              />
            )}
          </Field>
        )}
        <Field
          label={replaced ? "Nouvelle valeur" : "Valeur"}
          hint="Personne ne pourra la relire ici."
          error={long ? `${VARIABLE_MAX} caractères au maximum.` : null}
        >
          {(field) => (
            <textarea
              {...field}
              className={shown ? "inp mono" : "inp mono masked"}
              rows={3}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={value}
              disabled={busy}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>
        <div>
          <button type="button" className="btn sm" aria-pressed={shown} onClick={() => setShown(!shown)}>
            <Icon name="eye" />
            {shown ? "Masquer" : "Afficher"}
          </button>
        </div>
        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn pri" disabled={busy || Boolean(problem) || !sent || long}>
            {busy ? "Envoi…" : replaced ? "Remplacer" : "Ajouter"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Les variables d'un service. La clé remet tout à zéro quand on en change. */
export const Variables = (context: Context) => <ServiceVariables key={context.service.id} {...context} />;

function ServiceVariables({ details: { project }, service, busy, act }: Context) {
  const { history, launching, start } = useDeployingContext();
  const phone = usePhone();
  const [known, setKnown] = useState<Known | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ name: string | null } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(
    () =>
      fetchVariables(project.id, service.id).then(
        (found) => {
          setKnown(found);
          setError(null);
        },
        (failure: Error) => setError(failure.message),
      ),
    [project.id, service.id],
  );
  useEffect(() => {
    load();
  }, [load]);

  const variables = known?.variables;
  const { manage } = project.access;
  const last = history?.find(({ serviceId }) => serviceId === service.id);
  const stale = Boolean(last && known && known.changedAt > last.createdAt);

  const actions = (name: string) =>
    manage && (
      <span className="end-group">
        <button
          type="button"
          className={phone ? "btn icon" : "btn sm"}
          aria-label={`Remplacer ${name}`}
          disabled={busy}
          onClick={() => setEditing({ name })}
        >
          {phone ? <Icon name="edit" /> : "Remplacer"}
        </button>
        <button
          type="button"
          className={phone ? "btn icon danger" : "btn sm danger"}
          aria-label={`Supprimer ${name}`}
          disabled={busy}
          onClick={() => setRemoving(name)}
        >
          {phone ? <Icon name="trash" /> : "Supprimer"}
        </button>
      </span>
    );
  const add = manage && (
    <button
      type="button"
      className="btn pri"
      disabled={busy || !project.host || !variables}
      onClick={() => setEditing({ name: null })}
    >
      <Icon name="plus" />
      Ajouter une variable
    </button>
  );
  const list = variables && variables.length > 0 && variables;

  return (
    <>
      {error && <p className="banner bad">{error}</p>}
      {stale && (
        <div className="banner gold between wrap" role="status">
          <span>Des variables ont changé depuis le dernier déploiement.</span>
          {manage && (
            <button type="button" className="btn gold" disabled={launching} onClick={() => start([service.id])}>
              <Icon name="up" />
              Redéployer
            </button>
          )}
        </div>
      )}
      {phone && list ? (
        <ul className="plist" aria-label="Variables d'environnement">
          {list.map(({ name, at }) => (
            <li key={name} className="prow">
              <span className="t">
                <strong className="mono trunc">{name}</strong>
                <small>{formatAgo(at)}</small>
              </span>
              {actions(name)}
            </li>
          ))}
        </ul>
      ) : (
        <section className="card flush" aria-labelledby="variables-title">
          <CardHead id="variables-title" title="Variables d'environnement">
            {!phone && add}
          </CardHead>
          {list ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nom</th>
                    <th>Valeur</th>
                    <th>Changée</th>
                    {manage && <th className="end">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {list.map(({ name, at }) => (
                    <tr key={name}>
                      <td className="mono">{name}</td>
                      <td>
                        <Tag>écriture seule</Tag>
                      </td>
                      <td className="soft nowrap">{formatAgo(at)}</td>
                      {manage && <td className="end">{actions(name)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : variables ? (
            <Empty icon="key" title="Aucune variable">
              {project.host
                ? "Clés d'API, adresses de base de données, réglages : tout ce que le projet lit au démarrage."
                : "Choisis d'abord un hébergeur dans les réglages."}
            </Empty>
          ) : (
            !error && <Loading />
          )}
        </section>
      )}
      {project.host && (
        <p className="hint below">Les valeurs sont gardées par {PROVIDERS[project.host.id]}, jamais par le site.</p>
      )}
      {phone && add && <BottomBar>{add}</BottomBar>}
      {editing && (
        <Editor
          project={project}
          service={service}
          replaced={editing.name}
          taken={(variables ?? []).map(({ name }) => name)}
          onClose={() => setEditing(null)}
          onDone={(name) => {
            const done = `${name} ${editing.name ? "remplacée" : "ajoutée"}`;
            setEditing(null);
            act(load, done);
          }}
        />
      )}
      {removing && (
        <Confirm
          title={`Supprimer ${removing} ?`}
          action="Supprimer"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            act(async () => {
              await removeVariable(project.id, service.id, removing);
              await load();
            }, `${removing} supprimée`);
          }}
        >
          <p>Sa valeur ne pourra pas être récupérée.</p>
        </Confirm>
      )}
    </>
  );
}
