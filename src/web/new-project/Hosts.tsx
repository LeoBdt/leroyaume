import { useEffect, useState } from "react";
import { fetchHosts, type Host, KEYS, repositoryPage } from "../api";
import { arrive, lastKnown } from "../cache";
import { accountName, HOSTS, type HostId } from "../deployment";
import { LinkConfirm } from "../HostAccounts";
import { Icon, Loading, Pill } from "../ui";
import type { Draft } from "./draft";

type Choice = NonNullable<Draft["host"]>;
type Account = Host["mine"];

const usable = (account: Account | undefined) => Boolean(account && !account.lost);

/** Les comptes d'hébergeur de la personne, et le compte commun si elle y a droit. */
export function useHostAccounts(): Host[] | null {
  const [hosts, setHosts] = useState(() => lastKnown<Host[]>(KEYS.hosts));
  useEffect(() => {
    // Sans réponse, aucun hébergeur n'est proposé : le projet se crée sans.
    arrive(KEYS.hosts, fetchHosts).then(setHosts, () => setHosts((known) => known ?? []));
  }, []);
  return hosts;
}

/** Ce que le site propose d'emblée : le compte de la personne, sinon le compte commun, sinon rien. */
export function firstChoice(hosts: Host[]): Choice | null {
  const mine = hosts.find((host) => host.ready && usable(host.mine));
  if (mine) return { id: mine.id, shared: false };
  const shared = hosts.find((host) => host.ready && usable(host.shared));
  return shared ? { id: shared.id, shared: true } : null;
}

/** Le compte choisi, tel qu'on le lit : « Mon compte » ou « Compte du Royaume ». */
export const HostLine = ({ choice }: { choice: Choice }) => (
  <>
    <strong className={`host ${choice.id}`}>{HOSTS.find(({ id }) => id === choice.id)?.name}</strong>
    <span className="soft"> · {accountName(choice.shared)}</span>
  </>
);

function Accounts(props: {
  host: Host;
  choice: Draft["host"];
  onChoose: (choice: Choice) => void;
  onLink: () => void;
}) {
  const { host, choice, onChoose } = props;
  const [leaving, setLeaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const link = (
    <>
      <button
        type="button"
        className={host.shared === undefined ? "btn pri" : "btn sm"}
        disabled={leaving}
        onClick={() => setAsking(true)}
      >
        <Icon name="link" />
        {host.shared === undefined ? `Relier mon compte ${host.name}` : "Relier"}
      </button>
      {asking && (
        <LinkConfirm
          host={host}
          shared={false}
          onConfirm={() => {
            setLeaving(true);
            props.onLink();
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
  const mine = usable(host.mine);
  if (host.shared === undefined) {
    if (!mine) return <div className="accounts">{link}</div>;
    return (
      <div className="accounts">
        <div className="account">
          <span className="t">
            <strong>{accountName(false)}</strong>
            <small className="mono">{host.mine?.label}</small>
          </span>
          <Pill tone="ok">Relié</Pill>
        </div>
      </div>
    );
  }
  const picked = (shared: boolean) => choice?.id === host.id && choice.shared === shared;
  return (
    <div className="accounts">
      {mine ? (
        <button
          type="button"
          className="account"
          aria-pressed={picked(false)}
          onClick={() => onChoose({ id: host.id, shared: false })}
        >
          <span className="t">
            <strong>{accountName(false)}</strong>
            <small className="mono">{host.mine?.label}</small>
          </span>
          <Pill tone="ok">Relié</Pill>
        </button>
      ) : (
        <div className="account">
          <span className="t">
            <strong>{accountName(false)}</strong>
            <small>{host.mine ? "Accès perdu, à relier de nouveau" : "Pas encore relié"}</small>
          </span>
          {link}
        </div>
      )}
      <button
        type="button"
        className="account"
        aria-pressed={picked(true)}
        disabled={!usable(host.shared)}
        onClick={() => onChoose({ id: host.id, shared: true })}
      >
        <span className="t">
          <strong>{accountName(true)}</strong>
          {usable(host.shared) && <small>Payé en commun</small>}
        </span>
        {!usable(host.shared) && <Pill tone="off">{host.shared ? "À relier" : "Pas encore relié"}</Pill>}
      </button>
    </div>
  );
}

export interface HostsProps {
  /** `null` : pas encore lus. */
  hosts: Host[] | null;
  choice: Draft["host"];
  onChoose: (choice: Choice) => void;
  /** Part chez l'hébergeur relier le compte de la personne. */
  onLink: (host: Host["id"]) => void;
}

/** Où faire tourner le projet : ceux qui peuvent servir, puis les autres sur une ligne chacun. */
export function Hosts(props: HostsProps & { alwaysOn: boolean; suggested: HostId | null }) {
  const { alwaysOn, suggested, hosts } = props;
  if (!hosts) return <Loading />;
  const entries = HOSTS.map((host) => {
    const fits = host.always || !alwaysOn;
    return { ...host, fits, known: fits ? hosts.find(({ id, ready }) => id === host.id && ready) : undefined };
  });
  return (
    <>
      <ul className="opts" aria-labelledby="step-title">
        {entries.map(
          ({ id, name, kind, known }) =>
            known && (
              <li className="opt still" key={id}>
                <div className="between">
                  <strong className={`host ${id}`}>{name}</strong>
                  {suggested === id && <Pill tone="info">Conseillé pour ce dépôt</Pill>}
                </div>
                <span>{kind}.</span>
                <Accounts
                  host={known}
                  choice={props.choice}
                  onChoose={props.onChoose}
                  onLink={() => props.onLink(known.id)}
                />
                {props.choice?.id === id && (
                  <p className="hint">
                    {name} doit avoir accès au dépôt.{" "}
                    <a className="link" href={repositoryPage(id, props.choice.shared)} target="_blank" rel="noreferrer">
                      L'autoriser sur GitHub
                    </a>
                  </p>
                )}
              </li>
            ),
        )}
      </ul>
      <ul className="others" aria-label="Hébergeurs indisponibles">
        {entries.map(
          ({ id, name, kind, fits, known }) =>
            !known && (
              <li key={id}>
                <span className={`host ${id}`}>{name}</span>
                <small className="trunc">{kind}</small>
                <Pill tone="off">{fits ? "Non connecté" : "Incompatible"}</Pill>
              </li>
            ),
        )}
      </ul>
    </>
  );
}
