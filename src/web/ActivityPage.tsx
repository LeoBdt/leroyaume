import { useEffect, useState } from "react";
import { ACTIVITY_PAGE } from "../core/audit";
import { type Activity, fetchActivity, KEYS, type MemberSummary } from "./api";
import { arrive, lastKnown } from "./cache";
import { describeActivity, formatAgo } from "./labels";
import { usePhone } from "./phone";
import { Chips, Dot, Loading, Notice, PageHead, Pill } from "./ui";

const OUTCOMES = { ok: ["ok", "Fait"], refused: ["bad", "Refusé"], failed: ["bad", "Échoué"] } as const;

const FILTERS = [
  ["", "Tout"],
  ["ok", "Faites"],
  ["refused", "Refusées"],
] as const;

export const readActivity = (outcome: string) => arrive(KEYS.activity(outcome), () => fetchActivity({ outcome }));

export function ActivityPage({ members }: { members: MemberSummary[] }) {
  const [outcome, setOutcome] = useState("");
  const [activity, setActivity] = useState(() => lastKnown<Activity[]>(KEYS.activity("")));
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const phone = usePhone();

  useEffect(() => {
    // Une réponse arrivée après un changement de filtre ne concerne plus ce qui est affiché.
    let current = true;
    const show = (page: Activity[] | null) => {
      setActivity(page);
      setComplete(page !== null && page.length < ACTIVITY_PAGE);
    };
    show(lastKnown<Activity[]>(KEYS.activity(outcome)));
    readActivity(outcome).then(
      (page) => current && show(page),
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [outcome]);

  const more = async () => {
    const last = activity?.at(-1);
    if (!last) return;
    try {
      const page = await fetchActivity({ outcome, before: last.id });
      setComplete(page.length < ACTIVITY_PAGE);
      // Seulement si la liste n'a pas changé pendant la lecture.
      setActivity((shown) => (shown?.at(-1)?.id === last.id ? [...shown, ...page] : shown));
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  const none = activity?.length === 0 && (
    <div className="empty">
      <strong>Aucune action à montrer</strong>Les changements de droits et de suspension apparaissent ici.
    </div>
  );
  const further = !complete && activity !== null && (
    <div className="more">
      <button type="button" className="btn" onClick={more}>
        Voir plus
      </button>
    </div>
  );

  if (phone && !error) {
    return (
      <>
        <Chips label="Filtrer les actions" value={outcome} options={FILTERS} onChange={setOutcome} />
        {activity === null ? (
          <Loading />
        ) : (
          <section className="plist" aria-label="Actions">
            <ul>
              {activity.map((entry) => {
                const { what, reason } = describeActivity(entry, members);
                const [tone, label] = OUTCOMES[entry.outcome];
                return (
                  <li className="prow" key={entry.id}>
                    <span className="t">
                      {what}
                      {reason && <small>Refusé : {reason}</small>}
                      <small>
                        {entry.actorName ?? "Ancien membre"}, {formatAgo(Date.parse(entry.at))}
                      </small>
                    </span>
                    <Dot tone={tone} label={label} />
                  </li>
                );
              })}
            </ul>
            {none}
            {further}
          </section>
        )}
      </>
    );
  }

  return (
    <>
      <PageHead title="Journal" sub="Les actions qui ont modifié quelque chose sur le site, refus compris." />
      {error ? (
        <Notice title="Le journal ne s'affiche pas">{error}</Notice>
      ) : (
        <section className="card flush" aria-label="Actions" aria-busy={activity === null}>
          <div className="toolbar">
            <fieldset className="seg" aria-label="Filtrer les actions">
              {FILTERS.map(([value, label]) => (
                <button type="button" key={value} aria-pressed={outcome === value} onClick={() => setOutcome(value)}>
                  {label}
                </button>
              ))}
            </fieldset>
          </div>
          <div className="table-wrap">
            <table className="log">
              <thead>
                <tr>
                  <th>Quand</th>
                  <th>Qui</th>
                  <th>Action</th>
                  <th className="end">Résultat</th>
                </tr>
              </thead>
              <tbody>
                {activity?.map((entry) => {
                  const { what, reason } = describeActivity(entry, members);
                  const [tone, label] = OUTCOMES[entry.outcome];
                  return (
                    <tr key={entry.id}>
                      <td className="soft nowrap">{formatAgo(Date.parse(entry.at))}</td>
                      <td className="nowrap">{entry.actorName ?? "Ancien membre"}</td>
                      <td>
                        {what}
                        {reason && <small>Refusé : {reason}</small>}
                      </td>
                      <td className="end">
                        <Pill tone={tone}>{label}</Pill>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {activity === null && <Loading />}
          {none}
          {further}
        </section>
      )}
    </>
  );
}
