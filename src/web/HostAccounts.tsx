import { useCallback, useEffect, useState } from "react";
import { connectHost, disconnectHost, fetchHosts, type Host, KEYS } from "./api";
import { arrive, lastKnown, refresh } from "./cache";
import { HOSTS } from "./deployment";
import { formatAgo } from "./labels";
import { usePhone } from "./phone";
import { CardHead, Confirm, Icon, Loading, PageHead, Pill } from "./ui";

/** Comptes d'hébergeur : celui de la personne connectée, sur sa fiche, et le compte commun, dans Intégrations. */

const RESULTS: Record<string, string> = {
  annulee: "Le compte n'a pas été relié : tu as annulé.",
  expiree: "La demande a expiré. Recommence.",
  panne: "L'hébergeur ne répond pas comme prévu. Réessaie dans un instant.",
};

/** Message laissé dans l'adresse au retour de l'hébergeur. */
export function readResult(): string | null {
  const query = new URLSearchParams(location.search);
  const result = HOSTS.map(({ id }) => query.get(id)).find((value) => value !== null);
  return result ? (RESULTS[result] ?? null) : null;
}

function useHosts(shared: boolean) {
  const [hosts, setHosts] = useState(() => lastKnown<Host[]>(KEYS.hosts));
  const [error, setError] = useState(readResult);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((failure: Error) => {
    setError(failure.message);
    setBusy(false);
  }, []);
  useEffect(() => {
    // Le message est lu : une page rechargée ne le montre plus.
    if (location.search) history.replaceState(history.state, "", location.pathname);
    arrive(KEYS.hosts, fetchHosts).then(setHosts, fail);
  }, [fail]);
  const connect = (host: Host) => {
    setBusy(true);
    connectHost(host.id, shared).catch(fail);
  };
  const disconnect = (host: Host) => {
    setBusy(true);
    disconnectHost(host.id, shared)
      .then(() => refresh(KEYS.hosts, fetchHosts))
      .then((next) => {
        setHosts(next);
        setError(null);
        setBusy(false);
      })
      .catch(fail);
  };
  return { hosts, error, busy, connect, disconnect };
}

const Failure = ({ error }: { error: string | null }) =>
  error && (
    <p className="banner bad" role="alert">
      {error}
    </p>
  );

function Unlink(props: { host: Host; shared: boolean; onConfirm: () => void; onClose: () => void }) {
  const { name } = props.host;
  return (
    <Confirm
      title={props.shared ? `Délier le compte ${name} du Royaume ?` : `Délier ton compte ${name} ?`}
      action="Délier"
      danger
      onConfirm={() => {
        props.onClose();
        props.onConfirm();
      }}
      onClose={props.onClose}
    >
      <p>Ce qui tourne chez {name} continue de tourner, mais le site ne pourra plus agir dessus.</p>
    </Confirm>
  );
}

/** Avant de partir chez l'hébergeur : ce que le site lui demande, et ce qu'il en fait. */
export function LinkConfirm(props: { host: Host; shared: boolean; onConfirm: () => void; onClose: () => void }) {
  const { name } = props.host;
  return (
    <Confirm
      title={props.shared ? `Relier un compte ${name} au Royaume ?` : `Relier ton compte ${name} ?`}
      action={`Continuer vers ${name}`}
      onConfirm={() => {
        props.onClose();
        props.onConfirm();
      }}
      onClose={props.onClose}
    >
      <p>
        {name} va te demander un <strong>accès administrateur</strong> aux espaces que tu choisis.
      </p>
      <ul className="steps">
        <li>Il sert à créer, déployer et supprimer les projets. Sans lui, le site ne peut rien supprimer.</li>
        <li>Il couvre tout l'espace, mais le site n'agit que sur les projets créés depuis le Royaume.</li>
        <li>Tu peux délier le compte à tout moment.</li>
      </ul>
      {props.shared && (
        <p>
          Ce compte servira aux projets du Royaume, et c'est lui qui les paiera. Pour tes propres projets, relie ton
          compte depuis ta fiche.
        </p>
      )}
    </Confirm>
  );
}

type Account = NonNullable<Host["mine"]>;

/** Un compte dont l'hébergeur a coupé l'accès se relie de nouveau, à la place de l'ancien. */
const isLinked = (account: Account | null | undefined) => Boolean(account && !account.lost);
const describe = (account: Account) =>
  account.lost
    ? `${account.label} : accès perdu, à relier de nouveau`
    : `${account.label}, relié ${formatAgo(account.linkedAt)}`;

/** Relier ou délier. Un hébergeur que le site ne sait pas encore piloter reste grisé. */
function Action(props: {
  host: Host | undefined;
  linked: boolean;
  busy: boolean;
  strong?: boolean;
  onLink: (host: Host) => void;
  onUnlink: (host: Host) => void;
}) {
  const { host, linked, busy } = props;
  if (host && linked) {
    return (
      <button type="button" className="btn danger" disabled={busy} onClick={() => props.onUnlink(host)}>
        Délier
      </button>
    );
  }
  return (
    <button
      type="button"
      className={props.strong ? "btn pri" : "btn"}
      disabled={busy || !host?.ready}
      onClick={() => host && props.onLink(host)}
    >
      <Icon name="link" />
      Relier
    </button>
  );
}

/** Les comptes de la personne connectée. */
export function HostAccountsCard() {
  const { hosts, error, busy, connect, disconnect } = useHosts(false);
  const [leaving, setLeaving] = useState<Host | null>(null);
  const [joining, setJoining] = useState<Host | null>(null);
  return (
    <section className="card" aria-labelledby="hosts-title">
      <CardHead id="hosts-title" title="Mes comptes d'hébergeur" />
      <Failure error={error} />
      {!hosts && !error && <Loading />}
      {hosts && (
        <ul className="rows">
          {hosts.map((host) => (
            <li key={host.id}>
              <div className="t">
                <strong className={`host ${host.id}`}>{host.name}</strong>
                <small>{host.mine ? describe(host.mine) : "Aucun compte"}</small>
              </div>
              <Action host={host} linked={isLinked(host.mine)} busy={busy} onLink={setJoining} onUnlink={setLeaving} />
            </li>
          ))}
        </ul>
      )}
      {joining && (
        <LinkConfirm
          host={joining}
          shared={false}
          onConfirm={() => connect(joining)}
          onClose={() => setJoining(null)}
        />
      )}
      {leaving && (
        <Unlink host={leaving} shared={false} onConfirm={() => disconnect(leaving)} onClose={() => setLeaving(null)} />
      )}
    </section>
  );
}

/** Les comptes communs du Royaume. */
export function Integrations() {
  const { hosts, error, busy, connect, disconnect } = useHosts(true);
  const [leaving, setLeaving] = useState<Host | null>(null);
  const [joining, setJoining] = useState<Host | null>(null);
  const phone = usePhone();
  const entries = HOSTS.map((entry) => {
    const host = hosts?.find(({ id }) => id === entry.id);
    const account = host?.shared ?? null;
    return {
      ...entry,
      account,
      action: (
        <Action
          host={host}
          linked={isLinked(account)}
          busy={busy}
          strong={!phone}
          onLink={setJoining}
          onUnlink={setLeaving}
        />
      ),
    };
  });
  return (
    <>
      <PageHead title="Intégrations" sub="Les comptes communs du Royaume." />
      <Failure error={error} />
      {!hosts && !error && <Loading />}
      {hosts && phone && (
        <section className="card" aria-labelledby="shared-title">
          <CardHead id="shared-title" title="Comptes communs" />
          <ul className="rows">
            {entries.map(({ id, name, kind, account, action }) => (
              <li key={id}>
                <div className="t">
                  <strong className={`host ${id}`}>{name}</strong>
                  <small>{account ? describe(account) : kind}</small>
                </div>
                {action}
              </li>
            ))}
          </ul>
        </section>
      )}
      {hosts && !phone && (
        <div className="cards">
          {entries.map(({ id, name, kind, account, action }) => (
            <section className="card integration" key={id} aria-label={name}>
              <div className="between">
                <strong className={`host ${id}`}>{name}</strong>
                <Pill tone={!account ? "off" : account.lost ? "bad" : "ok"}>
                  {!account ? "Non relié" : account.lost ? "À relier" : "Relié"}
                </Pill>
              </div>
              <p>{kind}</p>
              <div className="between">
                <span className="soft trunc">{account ? account.label : "Aucun compte commun"}</span>
                {action}
              </div>
            </section>
          ))}
        </div>
      )}
      {joining && (
        <LinkConfirm host={joining} shared onConfirm={() => connect(joining)} onClose={() => setJoining(null)} />
      )}
      {leaving && (
        <Unlink host={leaving} shared onConfirm={() => disconnect(leaving)} onClose={() => setLeaving(null)} />
      )}
    </>
  );
}
