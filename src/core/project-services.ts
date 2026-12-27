import type { HostAccess } from "./host-accounts";
import { leaveService } from "./hosting";
import type { Member } from "./members";
import { MAX_SERVICES, runsAlwaysOn } from "./project-rules";
import { apply, demand, load, type Project, purgeExpired } from "./projects";
import { Refusal } from "./refusal";
import { insertService, type Service, type ServiceInput, toServiceColumns } from "./services";

/** Ajouter, régler et retirer les services d'un projet qui existe déjà. */

function find(project: Project, serviceId: string): Service {
  const service = project.services.find(({ id }) => id === serviceId);
  if (!service) throw new Refusal("not_found");
  return service;
}

export async function addService(db: D1Database, actor: Member, id: string, service: ServiceInput): Promise<Project> {
  const current = await load(db, actor, id);
  const entry = { action: "project.service.add", detail: { service: service.name } };
  await demand(db, current.project.access.manage, actor, id, entry);
  if (current.project.services.length >= MAX_SERVICES) throw new Refusal("service_limit");
  if (service.subdomain) await purgeExpired(db).run();
  await apply(db, actor, current, entry, {}, ({ revision }) => [insertService(db, service, { id, revision })]);
  return (await load(db, actor, id)).project;
}

export async function updateService(
  db: D1Database,
  actor: Member,
  id: string,
  serviceId: string,
  change: Partial<ServiceInput>,
): Promise<Project> {
  const current = await load(db, actor, id);
  const { access } = current.project;
  const { name, kind, ...managed } = change;
  // Qui n'est pas dans l'équipe reçoit le même refus, que ce service existe ou non.
  const known = current.project.services.find((service) => service.id === serviceId);
  const entry = {
    action: "project.service.update",
    detail: { service: known?.name ?? serviceId, fields: Object.keys(change) },
  };
  const card = name !== undefined || kind !== undefined;
  const allowed = (!card || access.edit) && (Object.keys(managed).length === 0 || access.manage);
  await demand(db, allowed, actor, id, entry);
  const service = find(current.project, serviceId);
  if (managed.subdomain) await purgeExpired(db).run();
  // Changer de type remet « tourne en continu » à la valeur habituelle de ce type, sauf choix contraire.
  const typed = kind !== undefined && kind !== service.kind ? { alwaysOn: runsAlwaysOn(kind) } : {};
  const columns = toServiceColumns({ ...typed, ...change });
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db
      .prepare(
        `UPDATE services SET ${columns.map(([column]) => `${column} = ?`).join(", ")}
         WHERE id = ? AND project_id = ? AND ${applied}`,
      )
      .bind(...columns.map(([, value]) => value), serviceId, id, id, guard.revision),
  ]);
  return (await load(db, actor, id)).project;
}

/** Retire un service et libère son adresse. Un projet en garde toujours au moins un. */
export async function removeService(
  db: D1Database,
  access: HostAccess,
  actor: Member,
  id: string,
  serviceId: string,
  confirmation: unknown,
): Promise<{ project: Project; left: boolean }> {
  const current = await load(db, actor, id);
  const known = current.project.services.find((service) => service.id === serviceId);
  const entry = { action: "project.service.remove", detail: { service: known?.name ?? serviceId } };
  await demand(db, current.project.access.manage, actor, id, entry);
  const service = find(current.project, serviceId);
  if (current.project.services.length === 1) throw new Refusal("last_service");
  if (confirmation !== service.name) throw new Refusal("invalid");
  const left = await leaveService(db, access, id, serviceId, actor.id);
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db
      .prepare(`DELETE FROM services WHERE id = ? AND project_id = ? AND ${applied}`)
      .bind(serviceId, id, id, guard.revision),
  ]);
  return { project: (await load(db, actor, id)).project, left };
}
