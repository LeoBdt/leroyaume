import { useCallback, useEffect, useState } from "react";
import { ApiError, connectGithub, disconnectGithub, fetchGithub, type Github, KEYS, refreshGithub } from "./api";
import { arrive, lastKnown, refresh } from "./cache";
import { formatAgo } from "./labels";
import { CardHead, Choice, Confirm, Field, Icon, Loading } from "./ui";

/** Compte GitHub de la personne connectée, et choix d'un dépôt. */

const RESULTS: Record<string, string> = {
  annulee: "GitHub n'a pas été relié : tu as annulé.",
  expiree: "La demande a expiré. Recommence.",
  panne: "GitHub ne répond pas comme prévu. Réessaie dans un instant.",
};

/** Message laissé dans l'adresse au retour de GitHub. */
function readResult(): string | null {
  const result = new URLSearchParams(location.search).get("github");
  return result === null ? null : (RESULTS[result] ?? null);
}

export function useGithub() {
  const [github, setGithub] = useState(() => lastKnown<Github>(KEYS.github));
  const [error, setError] = useState(readResult);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((failure: Error) => {
    setError(failure.message);
    setBusy(false);
  }, []);
  useEffect(() => {
    // Le message est lu : une page rechargée ne le montre plus.
    if (location.search) history.replaceState(null, "", location.pathname);
    arrive(KEYS.github, fetchGithub).then(setGithub, fail);
  }, [fail]);
  const reload = (change: Promise<unknown>) => {
    setBusy(true);
    return change
      .then(() => refresh(KEYS.github, fetchGithub))
      .then((next) => {
        setGithub(next);
        setError(null);
        setBusy(false);
      });
  };
  /** Passe par GitHub, qui redemande à la personne qui elle est. */
  const relink = () => {
    setBusy(true);
    connectGithub().catch(fail);
  };
  /** Relit la liste sur place. GitHub ne s'ouvre que si le site ne peut pas vérifier les droits sans lui. */
  const connect = () => {
    if (!github?.account) return relink();
    reload(refreshGithub()).catch((failure: Error) =>
      failure instanceof ApiError && failure.code === "github_reconnect" ? relink() : fail(failure),
    );
  };
  const disconnect = () => {
    reload(disconnectGithub()).catch(fail);
  };
  return { github, error, busy, connect, disconnect };
}

const plural = (count: number) => (count > 1 ? `${count} dépôts` : `${count} dépôt`);

export function InstallHelp({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <Confirm
      title="Mon dépôt n'apparaît pas"
      action="Ouvrir GitHub"
      onConfirm={() => {
        window.open(url, "_blank", "noopener");
        onClose();
      }}
      onClose={onClose}
    >
      <p>Le Royaume ne voit que les dépôts où son application GitHub est installée, et où tu peux écrire.</p>
      <ol className="steps">
        <li>Sur GitHub, choisis ton compte ou ton organisation.</li>
        <li>Sélectionne « Only select repositories » et coche le dépôt à mettre en ligne.</li>
        <li>Reviens ici et actualise la liste.</li>
      </ol>
      <p>
        Première fois avec cette organisation ?{" "}
        <button type="button" className="link" onClick={() => connectGithub().catch(onClose)}>
          Relie GitHub à nouveau
        </button>
      </p>
    </Confirm>
  );
}

/** Prévient quand l'application a été autorisée partout, alors qu'un seul dépôt suffit. */
export const ScopeWarning = ({ github }: { github: Github }) =>
  github.account?.allRepositories && !github.account.expired ? (
    <p className="banner flex wrap">
      <Icon name="key" />
      Le Royaume peut lire tous tes dépôts.
      <a className="link" href={github.installUrl} target="_blank" rel="noreferrer">
        Limiter à certains
      </a>
    </p>
  ) : null;

export function RepositoryField(props: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (repository: string, branch: string) => void;
}) {
  const { github, error, busy, connect } = useGithub();
  const [helping, setHelping] = useState(false);
  const { value } = props;
  const ready = Boolean(github?.account && !github.account.expired);
  const repositories = github?.repositories ?? [];
  const known = repositories.some(({ name }) => name === value);
  const disabled = props.disabled || busy;
  const choose = (name: string) =>
    props.onChange(name, repositories.find((repository) => repository.name === name)?.defaultBranch ?? "main");

  return (
    <div>
      <Field label={props.label} error={error}>
        {(field) => (
          <Choice
            {...field}
            className="inp mono"
            value={value}
            disabled={disabled || !github || (!ready && !value)}
            onChange={(event) => choose(event.target.value)}
          >
            <option value="">{ready || !github ? "Aucun" : "Relie GitHub pour choisir un dépôt"}</option>
            {value && !known && <option value={value}>{value}</option>}
            {repositories.map(({ id, name }) => (
              <option key={id} value={name}>
                {name}
              </option>
            ))}
          </Choice>
        )}
      </Field>
      {github && (
        <div className="flex wrap under">
          <button type="button" className="btn sm" disabled={disabled} onClick={connect}>
            <Icon name={github.account ? "refresh" : "git"} />
            {github.account ? "Actualiser la liste" : "Relier GitHub"}
          </button>
          {github.account && (
            <button type="button" className="btn sm ghost" disabled={disabled} onClick={() => setHelping(true)}>
              Mon dépôt n'apparaît pas
            </button>
          )}
        </div>
      )}
      {helping && github && <InstallHelp url={github.installUrl} onClose={() => setHelping(false)} />}
    </div>
  );
}

export function GithubCard() {
  const { github, error, busy, connect, disconnect } = useGithub();
  const [asking, setAsking] = useState<"help" | "remove" | null>(null);
  const account = github?.account;
  const close = () => setAsking(null);
  return (
    <section className="card" aria-labelledby="github-title">
      <CardHead id="github-title" title="GitHub">
        {account && <span className="mono soft">@{account.login}</span>}
      </CardHead>
      {error && (
        <p className="status bad para" role="alert">
          {error}
        </p>
      )}
      {!github && !error && <Loading />}
      {github && (
        <>
          <ScopeWarning github={github} />
          <p className="soft para">
            {!account
              ? "Relie ton compte pour choisir les dépôts à mettre en ligne."
              : account.expired
                ? `Liste lue ${formatAgo(account.syncedAt)}. Actualise-la pour choisir un dépôt.`
                : `${plural(github.repositories.length)}${account.complete ? "" : ", liste incomplète"}, lus ${formatAgo(account.syncedAt)}.`}
          </p>
          <div className="flex wrap">
            <button type="button" className={account ? "btn" : "btn pri"} disabled={busy} onClick={connect}>
              <Icon name={account ? "refresh" : "git"} />
              {account ? "Actualiser" : "Relier GitHub"}
            </button>
            {account && (
              <>
                <button type="button" className="btn" disabled={busy} onClick={() => setAsking("help")}>
                  Ajouter un dépôt
                </button>
                <button type="button" className="btn danger" disabled={busy} onClick={() => setAsking("remove")}>
                  Retirer
                </button>
              </>
            )}
          </div>
        </>
      )}
      {asking === "help" && github && <InstallHelp url={github.installUrl} onClose={close} />}
      {asking === "remove" && (
        <Confirm
          title="Retirer GitHub ?"
          action="Retirer"
          danger
          onConfirm={() => {
            close();
            disconnect();
          }}
          onClose={close}
        >
          <p>
            Le site oublie ton compte et ta liste de dépôts. Tes projets gardent leur dépôt. L'application, elle, se
            désinstalle depuis les réglages de ton compte GitHub.
          </p>
        </Confirm>
      )}
    </section>
  );
}
