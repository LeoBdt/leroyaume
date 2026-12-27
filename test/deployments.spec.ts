import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanLine, planOf, tidy } from "../src/core/deployments";
import { sealPlace } from "../src/core/host-accounts";
import { trashLimit } from "../src/core/projects";
import { seal } from "../src/core/seal";
import { hostAccess } from "../src/http/hosts";
import { call, errorOf, giveRepositories, signIn } from "./helpers";

type Person = Awaited<ReturnType<typeof signIn>>;
interface Sent {
  query: string;
  variables: Record<string, unknown>;
  account: string | null;
}

const REPOSITORY = "royaume/gazette";
const REFUSED = "User does not have access to the repo";

/** Faux Railway : garde ses projets en mémoire et répond comme le vrai. */
function fakeRailway() {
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
      railway.runs.push({ id, service: String(variables.service) });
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
    const { query, variables = {} } = (await request.json()) as Sent;
    sent.push({ query, variables, account: request.headers.get("Authorization") });
    const refused = Object.keys(railway.refuse).find((operation) => query.includes(`${operation}(`));
    if (refused) return Response.json({ data: null, errors: [{ message: railway.refuse[refused] }] });
    return Response.json({ data: answer(query, variables) });
  });
  return railway;
}

/** Relie un compte Railway sans passer par Railway. `null` : le compte commun. */
async function giveAccount(memberId: string | null) {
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

const send = (
  who: Person,
  method: string,
  path: string,
  body: unknown = {},
  headers: Record<string, string> = who.headers,
) => call(`/api/projects${path}`, { method, headers, body: JSON.stringify(body) });

interface Made {
  id: string;
  name: string;
  services: { id: string; status: string | null; url: string | null }[];
}
let count = 0;
async function create(who: Person, change: object = {}): Promise<Made> {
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
const deploy = (who: Person, { id, services }: Made, index = 0) =>
  send(who, "POST", `/${id}/services/${services[index]?.id}/deploy`);
const show = async (who: Person, { id }: Made) =>
  ((await (await who.get(`/api/projects/${id}`)).json()) as { project: Made }).project;

interface Told {
  deployments: { status: string; commit: string | null; message: string | null; actorName: string | null }[];
  problem: string | null;
}
async function history(who: Person, { id }: Made): Promise<Told> {
  // Chaque lecture du test compte : on oublie celle d'avant.
  await env.DB.prepare("UPDATE hostings SET checked_at = 0 WHERE project_id = ?").bind(id).run();
  return (await (await who.get(`/api/projects/${id}/deployments`)).json()) as Told;
}

let railway: ReturnType<typeof fakeRailway>;
let owner: Person;
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Un dépôt ne sert qu'à un projet à la fois.
  await env.DB.prepare("DELETE FROM projects").run();
  railway = fakeRailway();
  owner = await signIn();
  await giveAccount(owner.id);
});
afterEach(() => vi.restoreAllMocks());

describe("lancer un déploiement", () => {
  it("crée tout chez l'hébergeur dans l'ordre, règle la construction, puis branche le dépôt", async () => {
    const project = await create(owner, {
      services: [{ name: "site", kind: "site", subdomain: "ordre", folder: "apps/web", buildCommand: "pnpm build" }],
    });
    expect((await deploy(owner, project)).status).toBe(200);
    const order = [
      "projectCreate",
      "serviceCreate",
      "serviceInstanceUpdate",
      "serviceDomainCreate",
      "serviceConnect",
      "serviceInstanceAutoDeployUpdate",
    ];
    const seen = railway.sent.flatMap(({ query }) => order.filter((operation) => query.includes(`${operation}(`)));
    expect(seen).toEqual(order);
    expect(railway.last("serviceInstanceUpdate")?.variables.input).toEqual({
      rootDirectory: "apps/web",
      dockerfilePath: null,
      buildCommand: "pnpm build",
    });
    expect(railway.last("serviceConnect")?.variables.input).toEqual({ repo: REPOSITORY, branch: "main" });
    expect(railway.last("serviceInstanceAutoDeployUpdate")?.variables.input).toMatchObject({ enabled: false });
    expect(new Set(railway.sent.map(({ account }) => account))).toEqual(new Set([`Bearer acces-de-${owner.id}`]));
    const [service] = (await show(owner, project)).services;
    expect(service).toMatchObject({ status: "waiting", url: expect.stringMatching(/\.up\.railway\.app$/) });
  });

  it("redéploie sans rien créer de nouveau", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    expect(await errorOf(await deploy(owner, project))).toBe("deploying");
    railway.status = "SUCCESS";
    await history(owner, project);
    expect((await deploy(owner, project)).status).toBe(200);
    for (const once of ["projectCreate", "serviceCreate", "serviceDomainCreate", "serviceConnect"]) {
      expect(railway.count(once)).toBe(1);
    }
    expect(railway.count("serviceInstanceDeployV2")).toBe(1);
    expect((await history(owner, project)).deployments).toHaveLength(2);
  });

  it("ne crée qu'un projet pour deux clics simultanés", async () => {
    const project = await create(owner);
    const answers = await Promise.all([deploy(owner, project), deploy(owner, project)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(railway.count("projectCreate")).toBe(1);
  });

  it("dit que le dépôt n'est pas ouvert à l'hébergeur, puis reprend là où il en était", async () => {
    const project = await create(owner);
    railway.refuse = { serviceConnect: REFUSED };
    for (let attempt = 0; attempt < 3; attempt++) {
      const refused = await deploy(owner, project);
      expect([refused.status, await errorOf(refused)]).toEqual([409, "host_repository"]);
    }
    expect((await show(owner, project)).services[0]?.status).toBeNull();
    railway.refuse = {};
    expect((await deploy(owner, project)).status).toBe(200);
    expect(railway.count("projectCreate")).toBe(1);
    expect(railway.count("serviceCreate")).toBe(1);
    expect(railway.count("serviceDomainCreate")).toBe(1);
  });

  it("recrée tout quand le projet a disparu chez l'hébergeur", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    railway.status = "SUCCESS";
    await history(owner, project);
    railway.refuse = { serviceInstanceUpdate: "Not Authorized" };
    expect(await errorOf(await deploy(owner, project))).toBe("host_gone");
    railway.refuse = {};
    expect((await deploy(owner, project)).status).toBe(200);
    expect(railway.count("projectCreate")).toBe(2);
  });

  it("traduit une limite, une attente et une panne, et les note au journal", async () => {
    const project = await create(owner);
    for (const [message, code] of [
      ["Free plan resource provision limit exceeded", "host_refused"],
      ["Rate limit exceeded", "host_busy"],
    ] as const) {
      railway.refuse = { projectCreate: message };
      expect(await errorOf(await deploy(owner, project))).toBe(code);
    }
    const { results } = await env.DB.prepare(
      "SELECT outcome, detail FROM audit_log WHERE action = 'project.deploy' AND project_id = ?",
    )
      .bind(project.id)
      .all<{ outcome: string; detail: string }>();
    expect(results.map(({ outcome }) => outcome)).toEqual(["failed", "failed"]);
    expect(JSON.stringify(results)).not.toContain("provision limit");
  });

  it("demande un hébergeur et un dépôt", async () => {
    expect(await errorOf(await deploy(owner, await create(owner, { host: null })))).toBe("no_host");
    const bare = await create(owner, { repository: undefined });
    expect(await errorOf(await deploy(owner, bare))).toBe("no_repository");
    expect(railway.sent).toHaveLength(0);
  });
});

describe("arrêter un service", () => {
  const stop = (who: Person, { id, services }: Made) => send(who, "POST", `/${id}/services/${services[0]?.id}/stop`);

  const resume = (who: Person, { id, services }: Made) =>
    send(who, "POST", `/${id}/services/${services[0]?.id}/resume`);

  it("l'éteint, puis le rallume tel quel, sans rien reconstruire", async () => {
    const project = await create(owner);
    expect(await errorOf(await stop(owner, project))).toBe("not_running");
    await deploy(owner, project);
    expect(await errorOf(await stop(owner, project))).toBe("deploying");
    railway.status = "SUCCESS";
    await history(owner, project);
    const [before] = (await show(owner, project)).services;
    expect((await stop(owner, project)).status).toBe(200);
    expect((await show(owner, project)).services[0]).toMatchObject({ status: "removed", url: before?.url });
    expect((await history(owner, project)).deployments).toMatchObject([{ status: "removed" }]);
    expect((await resume(owner, project)).status).toBe(200);
    expect((await history(owner, project)).deployments).toMatchObject([{ status: "ok" }]);
    expect(railway.count("deploymentRemove") + railway.count("serviceInstanceDeployV2")).toBe(0);
    const { results } = await env.DB.prepare(
      "SELECT outcome FROM audit_log WHERE action IN ('project.stop', 'project.resume') ORDER BY id",
    ).all<{ outcome: string }>();
    expect(results.at(-1)).toEqual({ outcome: "ok" });
  });

  it("demande de redéployer quand il n'y a plus rien à rallumer", async () => {
    const project = await create(owner);
    expect(await errorOf(await resume(owner, project))).toBe("not_running");
    await deploy(owner, project);
    railway.status = "SUCCESS";
    await history(owner, project);
    expect(await errorOf(await resume(owner, project))).toBe("not_running");
    await stop(owner, project);
    railway.refuse = { deploymentRestart: "Deployment not found" };
    expect(await errorOf(await resume(owner, project))).toBe("not_running");
    railway.refuse = {};
    expect((await resume(await signIn(), project)).status).toBe(403);
    expect((await deploy(owner, project)).status).toBe(200);
    expect(railway.count("serviceCreate")).toBe(1);
  });

  it("éteint aussi la version qui tourne derrière un échec", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    railway.status = "SUCCESS";
    await history(owner, project);
    await deploy(owner, project);
    for (const [index, run] of railway.runs.entries()) run.status = index === 0 ? "SUCCESS" : "FAILED";
    expect((await history(owner, project)).deployments[0]?.status).toBe("failed");
    expect((await stop(owner, project)).status).toBe(200);
    expect(railway.count("deploymentRemove")).toBe(2);
    expect((await history(owner, project)).deployments.map(({ status }) => status)).toEqual(["removed", "removed"]);
  });

  it("est réservé à qui gère le projet, et dit pourquoi il échoue", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    railway.status = "SUCCESS";
    await history(owner, project);
    expect((await stop(await signIn(), project)).status).toBe(403);
    railway.refuse = { deploymentStop: "Rate limit exceeded" };
    expect(await errorOf(await stop(owner, project))).toBe("host_busy");
    expect((await show(owner, project)).services[0]?.status).toBe("ok");
    railway.refuse = {};
    expect((await stop(owner, project)).status).toBe(200);
  });
});

describe("variables d'environnement", () => {
  const SECRET = 'valeur-tres-secrete "42"\nseconde ligne';
  const path = ({ id, services }: Made, index = 0) => `/${id}/services/${services[index]?.id}/variables`;
  const set = (who: Person, project: Made, name: string, value: unknown = SECRET, index = 0) =>
    send(who, "PUT", path(project, index), { name, value });
  const names = async (who: Person, project: Made, index = 0) => {
    const { variables } = (await (await who.get(`/api/projects${path(project, index)}`)).json()) as {
      variables: { name: string }[];
    };
    return variables.map(({ name }) => name);
  };

  it("en règle une avant le premier déploiement, sans rien lancer, et le déploiement reprend le même service", async () => {
    const project = await create(owner);
    expect(await names(owner, project)).toEqual([]);
    expect(railway.sent).toHaveLength(0);
    expect((await set(owner, project, "CLE_API")).status).toBe(200);
    expect(railway.last("variableUpsert")?.variables.input).toMatchObject({
      name: "CLE_API",
      value: SECRET,
      skipDeploys: true,
    });
    expect(railway.runs).toHaveLength(0);
    expect((await deploy(owner, project)).status).toBe(200);
    expect(railway.count("projectCreate") + railway.count("serviceCreate")).toBe(2);
    expect((await set(owner, project, "CLE_API", "autre")).status).toBe(200);
    expect(await names(owner, project)).toEqual(["CLE_API"]);
    const before = Date.now();
    expect((await send(owner, "DELETE", path(project), { name: "CLE_API" })).status).toBe(200);
    // Partie de chez l'hébergeur, elle compte encore comme un changement à déployer.
    const left = (await (await owner.get(`/api/projects${path(project)}`)).json()) as { changedAt: number };
    expect(left).toMatchObject({ variables: [] });
    expect(left.changedAt).toBeGreaterThanOrEqual(before);
  });

  it("ne montre que celles du service, sans celles de l'hébergeur", async () => {
    const project = await create(owner, {
      services: [
        { name: "site", kind: "site", subdomain: "deux-site" },
        { name: "bot", kind: "bot" },
      ],
    });
    await set(owner, project, "ZONE");
    await set(owner, project, "ADRESSE");
    await set(owner, project, "DU_BOT", SECRET, 1);
    expect(await names(owner, project)).toEqual(["ADRESSE", "ZONE"]);
    expect(await names(owner, project, 1)).toEqual(["DU_BOT"]);
  });

  it("ne garde ni ne rend jamais une valeur, même quand l'hébergeur échoue", async () => {
    const said = ["error", "warn", "log", "info"].map((level) =>
      vi.spyOn(console, level as "error").mockImplementation(() => {}),
    );
    const project = await create(owner);
    const answers = [await set(owner, project, "CLE_API")];
    railway.refuse = { variableUpsert: `Invalid value ${SECRET}` };
    const failed = await set(owner, project, "CLE_API");
    expect(failed.status).toBeGreaterThanOrEqual(400);
    answers.push(failed);
    railway.refuse = {};
    for (const read of [path(project), `/${project.id}`, `/${project.id}/deployments`]) {
      answers.push(await owner.get(`/api/projects${read}`));
    }
    const seen = await Promise.all(answers.map((answer) => answer.text()));
    const { results: tables } = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>();
    for (const { name } of tables)
      seen.push(JSON.stringify((await env.DB.prepare(`SELECT * FROM "${name}"`).all()).results));
    seen.push(JSON.stringify(said.map(({ mock }) => mock.calls.map((line) => line.map(String)))));
    expect(seen.join()).toContain("CLE_API");
    expect(seen.join()).not.toContain("tres-secrete");
    // Et le site ne demande jamais une réponse qui contiendrait des valeurs.
    const asked = railway.sent.filter(({ query }) => query.includes("variables(")).map(({ query }) => query);
    expect(asked.length).toBeGreaterThan(0);
    for (const query of asked) expect(query).not.toMatch(/\bvalue\b|\brawValue\b/);
  });

  it("laisse l'équipe lire les noms, et seulement un Gérant les changer", async () => {
    const [stranger, helper] = [await signIn(), await signIn()];
    const project = await create(owner);
    await set(owner, project, "CLE_API");
    await send(owner, "PUT", `/${project.id}/team/${helper.id}`, { role: "contributeur" });
    expect((await stranger.get(`/api/projects${path(project)}`)).status).toBe(403);
    expect(await names(helper, project)).toEqual(["CLE_API"]);
    const before = railway.sent.length;
    for (const who of [stranger, helper]) {
      expect((await set(who, project, "CLE_API")).status).toBe(403);
      expect((await send(who, "DELETE", path(project), { name: "CLE_API" })).status).toBe(403);
    }
    expect(railway.sent).toHaveLength(before);
    const { results } = await env.DB.prepare(
      "SELECT outcome FROM audit_log WHERE project_id = ? AND action LIKE 'project.variable.%' ORDER BY id",
    )
      .bind(project.id)
      .all<{ outcome: string }>();
    expect(results.map(({ outcome }) => outcome)).toEqual(["ok", "refused", "refused", "refused", "refused"]);
  });

  it("refuse un nom réservé ou mal formé, et une valeur vide ou trop longue", async () => {
    const project = await create(owner);
    for (const name of ["", "1A", "A-B", "A B", "RAILWAY_TOKEN", "railway_x", "A".repeat(101)]) {
      expect((await set(owner, project, name)).status).toBe(400);
    }
    for (const value of ["", 4, null, "a".repeat(8_001)]) {
      expect((await set(owner, project, "CLE_API", value)).status).toBe(400);
    }
    const other = await create(owner, { repository: undefined, host: null });
    expect(await errorOf(await set(owner, other, "CLE_API"))).toBe("no_host");
    // Un service d'un autre projet.
    const foreign = { ...project, services: other.services };
    expect((await set(owner, foreign, "CLE_API")).status).toBe(404);
    expect(railway.sent).toHaveLength(0);
  });
});

describe("droits sur un déploiement", () => {
  it("exige une session, notre origine et le jeton anti-falsification", async () => {
    const project = await create(owner);
    const { Cookie: _cookie, ...anonymous } = owner.headers;
    const { "X-CSRF-Token": _token, ...unproven } = owner.headers;
    for (const [method, path] of [
      ["POST", `/services/${project.services[0]?.id}/deploy`],
      ["POST", `/services/${project.services[0]?.id}/stop`],
      ["POST", `/services/${project.services[0]?.id}/resume`],
      ["PUT", `/services/${project.services[0]?.id}/variables`],
      ["DELETE", `/services/${project.services[0]?.id}/variables`],
      ["PUT", "/host"],
      ["DELETE", "/host"],
    ] as const) {
      const attempt = async (headers: Record<string, string>) =>
        (await send(owner, method, `/${project.id}${path}`, {}, headers)).status;
      expect(await attempt(anonymous)).toBe(401);
      expect(await attempt(unproven)).toBe(403);
      expect(await attempt({ ...owner.headers, Origin: "https://projet.royaume.test" })).toBe(403);
    }
    expect(railway.sent).toHaveLength(0);
  });

  it("réserve le lancement, l'historique et les journaux à l'équipe", async () => {
    const [stranger, admin] = [await signIn(), await signIn("admonce")];
    const project = await create(owner);
    expect((await deploy(stranger, project)).status).toBe(403);
    expect(railway.sent).toHaveLength(0);
    await deploy(owner, project);
    const logs = `/api/projects/${project.id}/services/${project.services[0]?.id}/logs?source=build`;
    expect((await stranger.get(`/api/projects/${project.id}/deployments`)).status).toBe(403);
    expect((await stranger.get(logs)).status).toBe(403);
    expect((await owner.get(logs)).status).toBe(200);
    railway.status = "SUCCESS";
    await history(owner, project);
    // Un Admonce lance le projet d'un autre : toujours sur le compte du propriétaire.
    expect((await deploy(admin, project)).status).toBe(200);
    expect(railway.sent.at(-1)?.account).toBe(`Bearer acces-de-${owner.id}`);
  });

  it("n'utilise le compte commun que si le propriétaire y a droit", async () => {
    const chief = await signIn("fullonce");
    await giveAccount(null);
    const project = await create(chief, { host: { id: "railway", shared: true } });
    await env.DB.prepare("UPDATE members SET role = 'utilisateur' WHERE id = ?").bind(chief.id).run();
    expect(await errorOf(await deploy(chief, project))).toBe("forbidden");
    expect(railway.sent).toHaveLength(0);
    await env.DB.prepare("UPDATE members SET role = 'fullonce' WHERE id = ?").bind(chief.id).run();
    expect((await deploy(chief, project)).status).toBe(200);
    expect(railway.sent.at(-1)?.account).toBe("Bearer acces-de-royaume");
  });
});

describe("suivre un déploiement", () => {
  it("reprend l'état, le commit et la personne, en une seule ligne", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    expect((await history(owner, project)).deployments).toEqual([
      expect.objectContaining({
        status: "building",
        commit: "abc1234",
        message: "Un titre",
        actorName: `Membre ${owner.id}`,
      }),
    ]);
    railway.status = "FAILED";
    expect((await history(owner, project)).deployments).toMatchObject([{ status: "failed" }]);
    // Remplacé par une nouvelle version, un échec reste un échec.
    railway.status = "REMOVED";
    expect((await history(owner, project)).deployments).toMatchObject([{ status: "failed" }]);
  });

  it("ne redemande pas l'état à l'hébergeur pour chaque personne qui regarde", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    const read = () => owner.get(`/api/projects/${project.id}/deployments`);
    await Promise.all([read(), read(), read()]);
    expect(railway.count("deployments")).toBe(1);
  });

  it("montre l'historique même quand l'hébergeur ne répond pas", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    railway.refuse = { deployments: "Rate limit exceeded" };
    expect(await history(owner, project)).toMatchObject({ problem: "host_busy", deployments: [{ status: "waiting" }] });
  });

  it("suit en arrière-plan, et abandonne un déploiement sans nouvelles", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    railway.status = "SUCCESS";
    await env.DB.prepare("UPDATE hostings SET checked_at = 0").run();
    await tidy(env.DB, hostAccess(env), trashLimit());
    expect((await show(owner, project)).services[0]?.status).toBe("ok");
    await env.DB.prepare("UPDATE deployments SET status = 'building', created_at = 1").run();
    railway.refuse = { deployments: "Rate limit exceeded" };
    await tidy(env.DB, hostAccess(env), trashLimit());
    expect((await show(owner, project)).services[0]?.status).toBe("failed");
  });

  it("nettoie les lignes de journal, sans rien en garder", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    await history(owner, project);
    const colour = String.fromCharCode(27);
    railway.logs = [
      { timestamp: "2026-01-01T00:00:00Z", severity: "error", message: `${colour}[31mcassé${colour}[0m \u202Eici` },
    ];
    const path = `/api/projects/${project.id}/services/${project.services[0]?.id}/logs`;
    const answer = (await (await owner.get(`${path}?source=build`)).json()) as { lines: unknown[] };
    expect(answer.lines).toEqual([{ at: Date.parse("2026-01-01T00:00:00Z"), text: "cassé ici", error: true }]);
    expect((await owner.get(`${path}?source=autre`)).status).toBe(400);
    expect(cleanLine("a".repeat(5000))).toHaveLength(1000);
  });
});

describe("quitter l'hébergeur", () => {
  const purge = (who: Person, { id, name }: Made) => send(who, "POST", `/${id}/purge`, { confirm: name });

  it("retire le projet après confirmation, et permet d'en changer", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    const choice = { id: "railway", shared: false };
    expect(await errorOf(await send(owner, "PUT", `/${project.id}/host`, choice))).toBe("host_running");
    expect((await send(owner, "DELETE", `/${project.id}/host`, { confirm: "autre" })).status).toBe(400);
    expect(railway.count("projectDelete")).toBe(0);
    const gone = await send(owner, "DELETE", `/${project.id}/host`, { confirm: project.name });
    expect(await gone.json()).toEqual({ left: false });
    expect(railway.count("projectDelete")).toBe(1);
    expect((await show(owner, project)).services[0]).toMatchObject({ status: "removed", url: null });
    expect((await send(owner, "PUT", `/${project.id}/host`, choice)).status).toBe(200);
  });

  it("supprime chez l'hébergeur avant d'effacer la fiche, et la garde s'il est en panne", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    await send(owner, "DELETE", `/${project.id}`);
    expect(railway.count("projectDelete")).toBe(0);
    railway.refuse = { projectDelete: "Rate limit exceeded" };
    expect(await errorOf(await purge(owner, project))).toBe("host_busy");
    expect((await owner.get(`/api/projects/${project.id}`)).status).toBe(200);
    railway.refuse = {};
    expect(await (await purge(owner, project)).json()).toEqual({ left: false });
    expect(railway.count("projectDelete")).toBe(2);
  });

  it("efface la fiche et dit que le reste est resté là-bas quand le compte est délié", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    await send(owner, "DELETE", `/${project.id}`);
    await env.DB.prepare("DELETE FROM host_accounts WHERE member_id = ?").bind(owner.id).run();
    expect(await (await purge(owner, project)).json()).toEqual({ left: true });
  });

  it("finit d'effacer un projet expiré, chez l'hébergeur d'abord", async () => {
    const project = await create(owner);
    await deploy(owner, project);
    await env.DB.prepare("UPDATE projects SET deleted_at = 1 WHERE id = ?").bind(project.id).run();
    const exists = () => env.DB.prepare("SELECT id FROM projects WHERE id = ?").bind(project.id).first();
    railway.refuse = { projectDelete: "Rate limit exceeded" };
    await tidy(env.DB, hostAccess(env), trashLimit());
    expect(await exists()).not.toBeNull();
    railway.refuse = {};
    await tidy(env.DB, hostAccess(env), trashLimit());
    expect(await exists()).toBeNull();
  });

  it("supprime un seul service", async () => {
    const services = ["site", "api"].map((name) => ({ name, kind: "api", subdomain: null }));
    const project = await create(owner, { services });
    await deploy(owner, project, 1);
    const path = `/${project.id}/services/${project.services[1]?.id}`;
    expect((await send(owner, "DELETE", path, { confirm: "api" })).status).toBe(200);
    expect(railway.count("serviceDelete")).toBe(1);
    expect(railway.count("projectDelete")).toBe(0);
  });
});

describe("ouverture d'un dépôt à l'hébergeur", () => {
  const DIRECT = "https://github.com/apps/railway-app/installations/new";
  const open = async (person: Person, shared = false) => {
    const response = await person.get(`/api/hosts/railway/github?shared=${shared}`);
    expect([response.status, response.headers.get("Cache-Control")]).toEqual([302, "no-store"]);
    return response.headers.get("Location") ?? "";
  };
  const accountIn = (location: string) =>
    new URLSearchParams(atob(new URL(location).searchParams.get("state") ?? "")).get("connect");

  it("part de Railway avec le compte de la personne, sans rien garder", async () => {
    const railway = fakeRailway();
    const person = await signIn();
    await giveAccount(person.id);
    const location = await open(person);
    expect(location).toMatch(/^https:\/\/backboard\.railway\.com\/login\/github\?state=[^&]+&install=1$/);
    expect(accountIn(location)).toBe("titulaire+essai@exemple.fr");
    expect(railway.sent.at(-1)?.account).toBe(`Bearer acces-de-${person.id}`);
    const { results } = await env.DB.prepare("SELECT * FROM host_accounts").all();
    const log = await env.DB.prepare("SELECT * FROM audit_log").all();
    expect(JSON.stringify([results, log.results])).not.toContain("exemple.fr");
  });

  it("ne montre le titulaire du compte commun qu'à qui gère les paramètres du site", async () => {
    const railway = fakeRailway();
    await giveAccount(null);
    expect(await open(await signIn("admonce"), true)).toBe(DIRECT);
    expect(railway.sent).toHaveLength(0);
    expect(accountIn(await open(await signIn("fullonce"), true))).toBe("titulaire+essai@exemple.fr");
  });

  it("ouvre la page de GitHub sans compte relié ou si l'hébergeur ne répond pas, et exige une session", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const person = await signIn();
    expect(await open(person)).toBe(DIRECT);
    await giveAccount(person.id);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 500 }));
    expect(await open(person)).toBe(DIRECT);
    expect((await call("/api/hosts/railway/github")).status).toBe(401);
  });
});

describe("construction", () => {
  const plan = (folder: string, build: string | null) => {
    const { folder: root, dockerfile, buildCommand } = planOf({ folder, build_command: build }, REPOSITORY, "main");
    return [root, dockerfile, buildCommand];
  };
  it("distingue une commande d'un Dockerfile, dans son dossier ou à la racine", () => {
    expect(plan("", null)).toEqual(["", null, null]);
    expect(plan("web", "pnpm build")).toEqual(["web", null, "pnpm build"]);
    expect(plan("web", "web/Dockerfile")).toEqual(["web", "Dockerfile", null]);
    expect(plan("web", "docker/web.Dockerfile")).toEqual(["", "docker/web.Dockerfile", null]);
    expect(plan("", "apps/web/Dockerfile")).toEqual(["", "apps/web/Dockerfile", null]);
    expect(plan("", "Dockerfile")).toEqual(["", "Dockerfile", null]);
    expect(plan("web", "docker build -f Dockerfile .")).toEqual(["web", null, "docker build -f Dockerfile ."]);
  });
});
