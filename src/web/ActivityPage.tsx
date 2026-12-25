import { useCallback, useEffect, useState } from "react";
import { ACTIVITY_PAGE } from "../core/audit";
import { type Activity, fetchActivity, type MemberSummary } from "./api";
import { describeActivity, formatAgo } from "./labels";
import { Notice, PageHead, Pill } from "./ui";

const OUTCOMES = { ok: ["ok", "Fait"], refused: ["bad", "Refusé"], failed: ["bad", "Échoué"] } as const;

const FILTERS = [
  ["", "Tout"],
  ["ok", "Faites"],
  ["refused", "Refusées"],
] as const;

export function ActivityPage({ members }: { members: MemberSummary[] }) {
  const [outcome, setOutcome] = useState("");
  const [activity, setActivity] = useState<Activity[] | null>(null);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (filter: string, before?: number) => {
    const page = await fetchActivity({ outcome: filter, ...(before !== undefined && { before }) });
    setComplete(page.length < ACTIVITY_PAGE);
    setActivity((shown) => (before === undefined ? page : [...(shown ?? []), ...page]));
  }, []);
  useEffect(() => {
    load(outcome).catch((failure: Error) => setError(failure.message));
  }, [load, outcome]);

  const more = () => load(outcome, activity?.at(-1)?.id).catch((failure: Error) => setError(failure.message));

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
          {activity?.length === 0 && (
            <div className="empty">
              <strong>Aucune action à montrer</strong>Les changements de droits et de suspension apparaissent ici.
            </div>
          )}
          {!complete && activity !== null && (
            <div className="more">
              <button type="button" className="btn" onClick={more}>
                Voir plus
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
