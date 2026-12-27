import { auditStatement } from "./audit";
import { accountOf, hold, prepare, release } from "./deployments";
import type { HostAccess } from "./host-accounts";
import { callHost, readHosting } from "./hosting";
import type { Variable } from "./hosts/contract";
import type { Member } from "./members";
import { demand, load } from "./projects";
import { Refusal } from "./refusal";
import { VARIABLE_MAX, variableProblem } from "./variable-rules";

/**
 * Variables d'environnement. Une valeur ne fait que passer : reçue d'une personne, remise à l'hébergeur, puis oubliée.
 * Rien ici ne la lit chez l'hébergeur, ne l'écrit en base, ni ne la met dans un journal ou une erreur.
 */

export function parseVariable(input: unknown): { name: string; value: string } {
  const { name, value } = (input ?? {}) as { name?: unknown; value?: unknown };
  if (typeof value !== "string" || value === "" || value.length > VARIABLE_MAX) throw new Refusal("invalid");
  return { name: parseVariableName({ name }), value };
}

export function parseVariableName(input: unknown): string {
  const name = (input as { name?: unknown } | null)?.name;
  if (typeof name !== "string" || variableProblem(name)) throw new Refusal("invalid");
  return name;
}

const findHostId = async (db: D1Database, id: string, serviceId: string) =>
  (
    await db
      .prepare("SELECT host_id FROM services WHERE id = ? AND project_id = ?")
      .bind(serviceId, id)
      .first<{ host_id: string | null }>()
  )?.host_id ?? null;

export interface Variables {
  variables: Variable[];
  /** Dernier changement, suppressions comprises. 0 : aucun. */
  changedAt: number;
}

/** Une variable supprimée ne laisse pas de date chez l'hébergeur : le journal, si. */
const removedAt = async (db: D1Database, id: string, service: string) =>
  Date.parse(
    (
      await db
        .prepare(
          `SELECT MAX(at) AS at FROM audit_log
           WHERE project_id = ? AND action = 'project.variable.remove' AND outcome = 'ok'
             AND json_extract(detail, '$.service') = ?`,
        )
        .bind(id, service)
        .first<{ at: string | null }>()
    )?.at ?? "",
  ) || 0;

/** Les noms, et la date de leur dernier changement. Lus chez l'hébergeur, jamais gardés. */
export async function readVariables(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  serviceId: string,
): Promise<Variables> {
  const { project } = await load(db, actor, id);
  if (!project.access.details) throw new Refusal("forbidden");
  const service = project.services.find((candidate) => candidate.id === serviceId);
  if (!service) throw new Refusal("not_found");
  const [hosting, hostId] = await Promise.all([readHosting(db, id), findHostId(db, id, serviceId)]);
  const place = hosting?.place;
  if (!place || !hostId) return { variables: [], changedAt: 0 };
  const [found, removed] = await Promise.all([
    callHost(db, access, hosting, actor.id, (module, token) => module.readVariables(token, place, hostId)),
    removedAt(db, id, service.name),
  ]);
  const variables = found
    .filter(({ name }) => !variableProblem(name))
    .map(({ name, at }) => ({ name, at }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { variables, changedAt: Math.max(removed, ...variables.map(({ at }) => at)) };
}

/** Ajoute ou remplace une variable. Elle prend effet au prochain déploiement, et peut être posée avant le premier. */
export async function setVariable(
  db: D1Database,
  access: HostAccess,
  founders: readonly string[],
  actor: Member,
  id: string,
  serviceId: string,
  { name, value }: { name: string; value: string },
): Promise<void> {
  const { project } = await load(db, actor, id);
  const service = project.services.find((candidate) => candidate.id === serviceId);
  const entry = { action: "project.variable.set", detail: { service: service?.name ?? serviceId, variable: name } };
  await demand(db, project.access.manage, actor, id, entry);
  if (!service) throw new Refusal("not_found");
  await noted(db, actor, id, entry, async () => {
    const [hosting, hostId] = await Promise.all([readHosting(db, id), findHostId(db, id, serviceId)]);
    const place = hosting?.place;
    if (place && hostId) {
      await callHost(db, access, hosting, actor.id, (module, token) =>
        module.setVariable(token, place, hostId, name, value),
      );
      return;
    }
    const account = hosting?.place ? hosting : await accountOf(db, founders, project);
    await hold(db, id, account);
    try {
      await callHost(db, access, account, actor.id, async (module, token) => {
        const made = await prepare(db, module, token, project, service);
        await module.setVariable(token, made.place, made.hostId, name, value);
      });
    } finally {
      await release(db, id);
    }
  });
}

export async function removeVariable(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  serviceId: string,
  name: string,
): Promise<void> {
  const { project } = await load(db, actor, id);
  const service = project.services.find((candidate) => candidate.id === serviceId);
  const entry = { action: "project.variable.remove", detail: { service: service?.name ?? serviceId, variable: name } };
  await demand(db, project.access.manage, actor, id, entry);
  await noted(db, actor, id, entry, async () => {
    const [hosting, hostId] = await Promise.all([readHosting(db, id), findHostId(db, id, serviceId)]);
    const place = hosting?.place;
    if (!place || !hostId) throw new Refusal("not_found");
    await callHost(db, access, hosting, actor.id, (module, token) => module.removeVariable(token, place, hostId, name));
  });
}

/** Écrit l'issue au journal. Le nom y figure, la valeur jamais. */
async function noted(
  db: D1Database,
  actor: Member,
  projectId: string,
  entry: { action: string; detail: { service: string; variable: string } },
  work: () => Promise<void>,
): Promise<void> {
  const write = (outcome: "ok" | "failed", reason?: string) =>
    auditStatement(db, {
      ...entry,
      actorId: actor.id,
      projectId,
      outcome,
      detail: { ...entry.detail, ...(reason && { reason }) },
    }).run();
  try {
    await work();
  } catch (error) {
    if (error instanceof Refusal) await write("failed", error.code);
    throw error;
  }
  await write("ok");
}
