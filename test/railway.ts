import { env } from "cloudflare:workers";
import { expect, vi } from "vitest";
import { sealPlace } from "../src/core/host-accounts";
import { seal } from "../src/core/seal";
import { call, giveRepositories, type signIn } from "./helpers";

export type Person = Awaited<ReturnType<typeof signIn>>;
export interface Sent {
  query: string;
  variables: Record<string, unknown>;
  account: string | null;
}

export const REPOSITORY = "royaume/gazette";
export const REFUSED = "User does not have access to the repo";

/** Faux Railway : garde ses projets en mémoire et répond comme le vrai. */
export function fakeRailway() {
  const sent: Sent[] = [];
  let made = 0;
  const railway = {
    sent,
    /** Message d'erreur à rendre, par opération. */
    refuse: {} as Record<string, string>,
    status: "BUILDING",
    runs: [] as {
      id: string;
      service: string;
      stopped?: boolean;
      status?: string;
      commit?: string;
      message?: string;
    }[],
    variables: new Map<string, { service: string; name: string; value: string }>(),
    logs: [] as { timestamp: string; severity: string; message: string }[],
    /** Répond aux demandes qui ne vont pas chez Railway. */
    elsewhere: null as ((request: Request) => Response | Promise<Response>) | null,
    count: (operation: string) => sent.filter(({ query }) => query.includes(`${operation}(`)).length,
    last: (operation: string) => sent.findLast(({ query }) => query.includes(`${operation}(`)),
  };
  const answer = (query: string, variables: Record<string, unknown>): object => {
    const input = variables.input as Record<string, string>;
    if (query.includes("email")) return { me: { email: "titulaire+essai@exemple.fr" } };
    if (query.includes("workspaces")) return { me: { workspaces: [{ id: "w1", name: "Atelier" }] } };
    if (query.includes("projectCreate(")) {
      return { projectCreate: { id: `p${++made}`, environments: { edges: [{ node: { id: `e${made}` } }] } } };
    }
    if (query.includes("serviceCreate(")) return { serviceCreate: { id: `s${++made}` } };
    if (query.includes("serviceDomainCreate("))
      return { serviceDomainCreate: { domain: `site-${++made}.up.railway.app` } };
    if (query.includes("serviceConnect(")) {
      railway.runs.push({
        id: `d${++made}`,
        service: String(variables.id),
        commit: "abc1234",
        message: "Un titre\nla suite",
      });
      return { serviceConnect: { id: variables.id } };
    }
    if (query.includes("serviceInstanceDeployV2(")) {
      const id = `d${++made}`;
      railway.runs.push({
        id,
        service: String(variables.service),
        ...(variables.commit ? { commit: String(variables.commit) } : {}),
      });
      return { serviceInstanceDeployV2: id };
    }
    if (query.includes("deploymentRemove(")) {
      const run = railway.runs.find(({ id }) => id === variables.id);
      if (run) run.status = "REMOVING";
      return { deploymentRemove: true };
    }
    for (const [operation, stopped] of [
      ["deploymentStop", true],
      ["deploymentRestart", false],
    ] as const) {
      if (!query.includes(`${operation}(`)) continue;
      const run = railway.runs.find(({ id }) => id === variables.id);
      if (run) run.stopped = stopped;
      return { [operation]: true };
    }
    if (query.includes("deployments(")) {
      return Object.fromEntries(
        Object.entries(variables as Record<string, { serviceId: string }>).map(([name, { serviceId }]) => [
          name,
          {
            edges: railway.runs
              .filter(({ service }) => service === serviceId)
              .map(({ id, status, commit, message, stopped = false }) => ({
                node: {
                  id,
                  status: status ?? railway.status,
                  deploymentStopped: stopped,
                  createdAt: new Date().toISOString(),
                  meta: { commitHash: commit, commitMessage: message },
                },
              })),
          },
        ]),
      );
    }
    if (query.includes("variableUpsert(")) {
      const { serviceId = "", name = "", value = "" } = input;
      railway.variables.set(`${serviceId}/${name}`, { service: serviceId, name, value });
      return { variableUpsert: true };
    }
    if (query.includes("variableDelete(")) {
      railway.variables.delete(`${input.serviceId}/${input.name}`);
      return { variableDelete: true };
    }
    if (query.includes("variables(")) {
      // Railway y ajoute les siennes.
      const services = new Set([...railway.variables.values()].map(({ service }) => service));
      const own = [...services].map((service) => ({ service, name: "RAILWAY_TOKEN" }));
      const edges = [...railway.variables.values(), ...own].map(({ service, name }) => ({
        node: { name, serviceId: service, updatedAt: "2026-01-02T03:04:05.000Z" },
      }));
      return { environment: { variables: { edges } } };
    }
    if (query.includes("Logs(")) return { lines: railway.logs };
    return { done: true, input };
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const request = new Request(url as RequestInfo, init as RequestInit);
    if (railway.elsewhere && !request.url.includes("railway")) return railway.elsewhere(request);
    const { query, variables = {} } = (await request.json()) as Sent;
    sent.push({ query, variables, account: request.headers.get("Authorization") });
    const refused = Object.keys(railway.refuse).find((operation) => query.includes(`${operation}(`));
    if (refused) return Response.json({ data: null, errors: [{ message: railway.refuse[refused] }] });
    return Response.json({ data: answer(query, variables) });
  });
  return railway;
}

/** Relie un compte Railway sans passer par Railway. `null` : le compte commun. */
export async function giveAccount(memberId: string | null) {
  const place = sealPlace("railway", memberId);
  await env.DB.prepare("DELETE FROM host_accounts WHERE host = 'railway' AND member_id IS ?").bind(memberId).run();
  await env.DB.prepare(
    `INSERT INTO host_accounts (id, host, member_id, external_id, label, token, linked_by, linked_at, access, access_until)
     VALUES (?, 'railway', ?, 'user', 'Atelier', ?, ?, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID().replaceAll("-", "").slice(0, 16),
      memberId,
      await seal(env.HOST_TOKENS_KEY, place, "durable"),
      memberId ?? "royaume",
      Date.now(),
      await seal(env.HOST_TOKENS_KEY, `${place}:court`, `acces-de-${memberId ?? "royaume"}`),
      Date.now() + 3_600_000,
    )
    .run();
}

export const send = (
  who: Person,
  method: string,
  path: string,
  body: unknown = {},
  headers: Record<string, string> = who.headers,
) => call(`/api/projects${path}`, { method, headers, body: JSON.stringify(body) });

export interface Made {
  id: string;
  name: string;
  services: { id: string; status: string | null; url: string | null }[];
}
let count = 0;
export async function create(who: Person, change: object = {}): Promise<Made> {
  await giveRepositories(who.id, [REPOSITORY]);
  const response = await send(who, "POST", "", {
    name: `Gazette ${++count}`,
    repository: REPOSITORY,
    services: [{ name: "site", kind: "site", subdomain: `gazette-${count}` }],
    host: { id: "railway", shared: false },
    ...change,
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: Made }).project;
}
export const deploy = (who: Person, { id, services }: Made, index = 0) =>
  send(who, "POST", `/${id}/services/${services[index]?.id}/deploy`);
export const show = async (who: Person, { id }: Made) =>
  ((await (await who.get(`/api/projects/${id}`)).json()) as { project: Made }).project;

export interface Told {
  deployments: { status: string; commit: string | null; message: string | null; actorName: string | null }[];
  problem: string | null;
}
export async function history(who: Person, { id }: Made): Promise<Told> {
  // Chaque lecture du test compte : on oublie celle d'avant.
  await env.DB.prepare("UPDATE hostings SET checked_at = 0 WHERE project_id = ?").bind(id).run();
  return (await (await who.get(`/api/projects/${id}/deployments`)).json()) as Told;
}
