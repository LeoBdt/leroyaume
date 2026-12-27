import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Activity } from "../src/core/audit";
import { findMember } from "../src/core/members";
import type { TeamRole } from "../src/core/project-rules";
import {
  createProject,
  type Project,
  type ProjectDetails,
  parseProjectInput,
  updateProject,
} from "../src/core/projects";
import { call, errorOf, FOUNDERS, giveRepositories, ORIGIN, signIn } from "./helpers";

type Person = Awaited<ReturnType<typeof signIn>>;

const DAY = 24 * 60 * 60 * 1000;
const GHOST = "aaaaaaaaaaaaaaaa";
const SITE = { name: "site", kind: "site" };
const REFUSED = { forbidden: 403, hidden: 404 };

const send = (who: Person, method: string, path: string, body?: unknown) =>
  call(`/api/projects${path}`, {
    method,
    headers: who.headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
const create = async (who: Person, fields: Record<string, unknown> = {}) => {
  const response = await send(who, "POST", "", { name: "Gazette", services: [SITE], ...fields });
  expect(response.status).toBe(201);
  return ((await response.json()) as { project: Project }).project;
};
const list = async (who: Person) =>
  ((await (await who.get("/api/projects")).json()) as { projects: Project[] }).projects;
const read = async (who: Person, id: string) => (await (await who.get(`/api/projects/${id}`)).json()) as ProjectDetails;
const join = async (owner: Person, id: string, who: Person, role: TeamRole) =>
  expect((await send(owner, "PUT", `/${id}/team/${who.id}`, { role })).status).toBe(200);
const serviceOf = ({ id, services }: Project, index = 0) => `/${id}/services/${services[index]?.id}`;
const age = (id: string, days: number) =>
  env.DB.prepare("UPDATE projects SET deleted_at = ? WHERE id = ?")
    .bind(Date.now() - days * DAY, id)
    .run();

describe("création", () => {
  it("crée un projet complet, visible par les autres sans ses détails", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    await giveRepositories(owner.id, ["leo/forge"]);
    const project = await create(owner, {
      name: "  Forge ",
      description: "Des gabarits",
      repository: "https://github.com/leo/forge.git",
      services: [{ name: "api", kind: "api", subdomain: "forge", folder: "./apps/api/" }],
    });
    expect(project).toMatchObject({
      name: "Forge",
      repository: "leo/forge",
      services: [
        { name: "api", kind: "api", subdomain: "forge", folder: "apps/api", alwaysOn: true, buildCommand: null },
      ],
      private: false,
      ownerId: owner.id,
      role: "proprietaire",
    });
    const seen = (await list(other)).find((entry) => entry.id === project.id);
    expect(seen).toMatchObject({ name: "Forge", role: null });
    expect(seen).not.toHaveProperty("repository");
    expect(seen?.services).toEqual([
      { id: project.services[0]?.id, name: "api", kind: "api", subdomain: "forge", status: null, url: null },
    ]);
    const details = await read(other, project.id);
    expect(details).toMatchObject({ team: [], activity: [] });
    expect(details.project).not.toHaveProperty("repository");
  });

  it("refuse les noms trompeurs, les dépôts et les adresses incorrects, et tout champ inconnu", async () => {
    const owner = await signIn();
    const cases: [Record<string, unknown>, string][] = [
      [{ name: "A" }, "invalid"],
      [{ name: "a\u202Eb" }, "invalid"],
      [{ name: "a".repeat(41) }, "invalid"],
      [{ kind: "site" }, "invalid"],
      [{ services: [] }, "invalid"],
      [{ services: "site" }, "invalid"],
      [{ services: Array(11).fill(SITE) }, "service_limit"],
      [{ repository: "https://ailleurs.example/leo/forge" }, "invalid"],
      [{ repository: "leo/.." }, "invalid"],
      [{ ownerId: "1" }, "invalid"],
      ...[
        { kind: "jeu" },
        { name: "" },
        { name: "a\u202Eb" },
        { subdomain: "Forge" },
        { subdomain: "a.b" },
        { subdomain: "-abc" },
        { subdomain: "xn--caf-dma" },
        { folder: "../secret" },
        { folder: "/etc" },
        { folder: "a//b" },
        { folder: "-rf" },
        { folder: "a;ls" },
        { buildCommand: "" },
        { buildCommand: "a\nb" },
        { buildCommand: "x".repeat(201) },
        { alwaysOn: "oui" },
        { projectId: "1" },
      ].map((wrong): [Record<string, unknown>, string] => [{ services: [{ ...SITE, ...wrong }] }, "invalid"]),
    ];
    for (const [fields, code] of cases) {
      expect(() => parseProjectInput({ name: "Gazette", services: [SITE], ...fields })).toThrow(code);
    }
    for (const subdomain of ["www", "admin", "mail", "mcp", "api-interne", "preprod"]) {
      const response = await send(owner, "POST", "", { name: "Gazette", services: [{ ...SITE, subdomain }] });
      expect(await errorOf(response)).toBe("subdomain_reserved");
    }
    expect((await list(owner)).filter((project) => project.ownerId === owner.id)).toEqual([]);
  });

  it("une adresse n'appartient qu'à un projet, même demandée deux fois en même temps", async () => {
    const [first, second] = [await signIn(), await signIn()];
    const input = { name: "Carte", services: [{ ...SITE, subdomain: "carte" }] };
    const answers = await Promise.all([send(first, "POST", "", input), send(second, "POST", "", input)]);
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([201, 409]);
    const mine = await create(first, { name: "Autre" });
    const taken = await send(first, "PATCH", serviceOf(mine), { subdomain: "carte" });
    expect(await errorOf(taken)).toBe("subdomain_taken");
  });

  it("respecte la limite de chacun, corbeille comprise et demandes simultanées comprises", async () => {
    const owner = await signIn();
    await env.DB.prepare("UPDATE members SET project_limit = 2 WHERE id = ?").bind(owner.id).run();
    const actor = await findMember(env.DB, FOUNDERS, owner.id);
    if (!actor) throw new Error("membre absent");
    const input = parseProjectInput({ name: "Gazette", services: [SITE] });
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => createProject(env.DB, actor, input)));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    const project = (await list(owner)).find((entry) => entry.ownerId === owner.id);
    await send(owner, "DELETE", `/${project?.id}`);
    expect(await errorOf(await send(owner, "POST", "", { name: "Encore", services: [SITE] }))).toBe("limit_reached");
    await age(project?.id ?? "", 8);
    await create(owner, { name: "Encore" });
  });

  it("demande le droit de créer, et un fondateur n'a pas de limite", async () => {
    const someone = await signIn();
    await env.DB.prepare("INSERT INTO member_permissions VALUES (?, 'projects.create', 0)").bind(someone.id).run();
    expect((await send(someone, "POST", "", { name: "Gazette", services: [SITE] })).status).toBe(403);
    const founder = await signIn("utilisateur", FOUNDERS[0]);
    await env.DB.prepare("UPDATE members SET project_limit = 0 WHERE id = ?").bind(founder.id).run();
    await create(founder);
  });
});

describe("ce que permet chaque rôle", () => {
  // Pour chaque action, les rôles qui y ont droit. Tous les autres sont refusés.
  const ACTIONS: [string, (id: string, guest: Person, service: string) => [string, string, unknown?], string[]][] = [
    ["modifier la fiche", (id) => ["PATCH", `/${id}`, { description: "x" }], ["contributeur", "gerant", "admonce"]],
    [
      "renommer un service",
      (id, _guest, service) => ["PATCH", `/${id}/services/${service}`, { name: "x" }],
      ["contributeur", "gerant", "admonce"],
    ],
    [
      "changer l'adresse",
      (id, _guest, service) => ["PATCH", `/${id}/services/${service}`, { subdomain: null }],
      ["gerant", "admonce"],
    ],
    [
      "ajouter un service",
      (id) => ["POST", `/${id}/services`, { name: crypto.randomUUID().slice(0, 20), kind: "bot" }],
      ["gerant", "admonce"],
    ],
    [
      "changer un réglage de déploiement",
      (id, _guest, service) => ["PATCH", `/${id}/services/${service}`, { buildCommand: "pnpm build" }],
      ["gerant", "admonce"],
    ],
    ["gérer l'équipe", (id, guest) => ["PUT", `/${id}/team/${guest.id}`, { role: "lecteur" }], ["gerant", "admonce"]],
    ["changer la visibilité", (id) => ["PATCH", `/${id}`, { private: false }], []],
    ["céder", (id, guest) => ["POST", `/${id}/transfer`, { owner: guest.id }], []],
    ["supprimer", (id) => ["DELETE", `/${id}`], []],
  ];
  for (const [label, request, allowed] of ACTIONS) {
    it(`${label} : ${["propriétaire", ...allowed].join(", ")}`, async () => {
      const [owner, guest] = [await signIn(), await signIn()];
      const team = { lecteur: await signIn(), contributeur: await signIn(), gerant: await signIn() };
      const people = { personne: await signIn(), ...team, admonce: await signIn("admonce") };
      const { id, services } = await create(owner);
      const service = services[0]?.id ?? "";
      await join(owner, id, guest, "lecteur");
      for (const role of ["lecteur", "contributeur", "gerant"] as const) await join(owner, id, team[role], role);
      for (const [role, person] of Object.entries(people)) {
        const response = await send(person, ...request(id, guest, service));
        if (allowed.includes(role)) expect(response.ok, role).toBe(true);
        else expect(response.status, role).toBe(REFUSED.forbidden);
      }
      expect((await send(owner, ...request(id, guest, service))).ok).toBe(true);
    });
  }

  it("un changement mêlant permis et interdit est refusé en entier", async () => {
    const [owner, helper] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    await join(owner, id, helper, "contributeur");
    expect((await send(helper, "PATCH", `/${id}`, { name: "Pris", private: true })).status).toBe(403);
    expect((await read(owner, id)).project.name).toBe("Gazette");
  });

  it("un Fullonce peut tout, y compris supprimer et céder", async () => {
    const [owner, chief, heir] = [await signIn(), await signIn("fullonce"), await signIn()];
    const { id } = await create(owner);
    await join(chief, id, heir, "lecteur");
    expect((await send(chief, "POST", `/${id}/transfer`, { owner: heir.id })).status).toBe(200);
    expect((await send(chief, "DELETE", `/${id}`)).status).toBe(200);
  });
});

describe("réglages de déploiement", () => {
  it("partent du type, et le suivent quand il change", async () => {
    const owner = await signIn();
    const site = await create(owner);
    expect(site.settings).toEqual({
      branch: "main",
      autoDeploy: true,
      waitCi: true,
      previews: true,
      announce: true,
    });
    const alwaysOn = async () => (await read(owner, site.id)).project.services[0]?.alwaysOn;
    expect(await alwaysOn()).toBe(false);
    await send(owner, "PATCH", serviceOf(site), { kind: "api" });
    expect(await alwaysOn()).toBe(true);
    await send(owner, "PATCH", serviceOf(site), { kind: "bot", alwaysOn: false });
    expect(await alwaysOn()).toBe(false);
  });

  it("s'enregistrent, et ne se montrent qu'à l'équipe", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    const change = { branch: "release/v1.2", autoDeploy: false, previews: false };
    expect((await send(owner, "PATCH", `/${id}`, change)).status).toBe(200);
    expect((await read(owner, id)).project.settings).toMatchObject(change);
    expect((await read(other, id)).project).not.toHaveProperty("settings");
    expect((await list(other)).find((project) => project.id === id)).not.toHaveProperty("settings");
  });

  it("refusent une branche douteuse", async () => {
    const owner = await signIn();
    const { id } = await create(owner);
    const branches = ["", "-force", "../secret", "a..b", "a//b", "a/", "a.lock", "a b", "a;ls", "x".repeat(101), 3];
    for (const branch of branches) {
      expect((await send(owner, "PATCH", `/${id}`, { branch })).status, String(branch)).toBe(400);
    }
    expect((await send(owner, "PATCH", `/${id}`, { autoDeploy: "oui" })).status).toBe(400);
  });
});

describe("services", () => {
  const BOT = { name: "bot", kind: "bot" };

  it("se créent avec le projet, dans l'ordre, chacun avec son adresse", async () => {
    const owner = await signIn();
    const services = [{ ...SITE, subdomain: "duo" }, BOT, { name: "écran", kind: "site", subdomain: "duo-ecran" }];
    const project = await create(owner, { services });
    expect(project.services.map(({ name, subdomain }) => [name, subdomain])).toEqual([
      ["site", "duo"],
      ["bot", null],
      ["écran", "duo-ecran"],
    ]);
  });

  it("deux noms ou deux adresses identiques annulent toute la création", async () => {
    const owner = await signIn();
    const twice = async (second: object) =>
      errorOf(await send(owner, "POST", "", { name: "Duo", services: [{ ...SITE, subdomain: "jumeau" }, second] }));
    expect(await twice({ ...BOT, name: "SITE" })).toBe("service_name_taken");
    expect(await twice({ ...BOT, subdomain: "jumeau" })).toBe("subdomain_taken");
    expect((await list(owner)).filter((project) => project.ownerId === owner.id)).toEqual([]);
    await create(owner, { services: [{ ...SITE, subdomain: "jumeau" }] });
  });

  it("s'ajoutent, se règlent et se retirent sans toucher aux autres", async () => {
    const owner = await signIn();
    const project = await create(owner);
    expect((await send(owner, "POST", `/${project.id}/services`, { ...BOT, subdomain: "crieur" })).status).toBe(201);
    const { project: grown } = await read(owner, project.id);
    expect(grown.services.map(({ name }) => name)).toEqual(["site", "bot"]);
    const change = { folder: "apps/bot", buildCommand: "docker/bot.Dockerfile", subdomain: null };
    expect((await send(owner, "PATCH", serviceOf(grown, 1), change)).status).toBe(200);
    const after = (await read(owner, project.id)).project;
    expect(after.services[1]).toMatchObject({ ...BOT, ...change, alwaysOn: true });
    expect(after.services[0]).toEqual(project.services[0]);
    // L'adresse libérée est tout de suite disponible.
    expect((await send(owner, "PATCH", serviceOf(grown), { subdomain: "crieur" })).status).toBe(200);

    expect((await send(owner, "DELETE", serviceOf(grown), {})).status).toBe(400);
    expect((await send(owner, "DELETE", serviceOf(grown), { confirm: "site" })).status).toBe(200);
    expect(await errorOf(await send(owner, "DELETE", serviceOf(grown, 1), { confirm: "bot" }))).toBe("last_service");
    const { results } = await env.DB.prepare("SELECT action FROM audit_log WHERE project_id = ? AND outcome = 'ok'")
      .bind(project.id)
      .all<{ action: string }>();
    expect(results.map(({ action }) => action.replace("project.", ""))).toEqual([
      "create",
      "service.add",
      "service.update",
      "service.update",
      "service.remove",
    ]);
  });

  it("un service d'un autre projet reste hors d'atteinte", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    const [mine, theirs] = [await create(owner), await create(other)];
    const path = `/${mine.id}/services/${theirs.services[0]?.id}`;
    expect((await send(owner, "PATCH", path, { name: "Pris" })).status).toBe(404);
    await send(owner, "POST", `/${mine.id}/services`, BOT);
    expect((await send(owner, "DELETE", path, { confirm: "site" })).status).toBe(404);
    expect((await read(other, theirs.id)).project.services[0]?.name).toBe("site");
  });

  it("dix au plus, même demandés en même temps", async () => {
    const owner = await signIn();
    const names = Array.from({ length: 9 }, (_, index) => ({ ...BOT, name: `bot-${index}` }));
    const { id } = await create(owner, { services: names });
    const add = (name: string) => send(owner, "POST", `/${id}/services`, { ...BOT, name });
    const answers = await Promise.all(["a", "b", "c"].map(add));
    expect(answers.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(await errorOf(await add("d"))).toBe("service_limit");
  });

  it("suivent ce qu'écrit encore la version précédente du site", async () => {
    const owner = await signIn();
    await env.DB.prepare(
      `INSERT INTO projects (id, name, description, kind, subdomain, owner_id, revision, created_at, updated_at, always_on)
       VALUES ('00000000000000ab', 'Ancien', '', 'api', 'ancien', ?, 'r', 1, 1, 1)`,
    )
      .bind(owner.id)
      .run();
    const only = async () => (await list(owner)).find(({ id }) => id === "00000000000000ab")?.services;
    expect(await only()).toMatchObject([{ name: "api", kind: "api", subdomain: "ancien", alwaysOn: true }]);
    await env.DB.prepare(
      "UPDATE projects SET subdomain = 'nouveau', revision = 's' WHERE id = '00000000000000ab'",
    ).run();
    expect(await only()).toMatchObject([{ kind: "api", subdomain: "nouveau" }]);
    const taken = await send(owner, "POST", "", { name: "Pris", services: [{ ...SITE, subdomain: "nouveau" }] });
    expect(await errorOf(taken)).toBe("subdomain_taken");
  });
});

describe("projet privé", () => {
  it("n'existe pas pour les autres, quoi qu'ils essaient", async () => {
    const [owner, other, reader, admin] = [await signIn(), await signIn(), await signIn(), await signIn("admonce")];
    const { id, services } = await create(owner, { name: "Complot", private: true });
    await join(owner, id, reader, "lecteur");
    const attempts: [string, string, unknown?][] = [
      ["PATCH", "", { name: "Pris" }],
      ["DELETE", ""],
      ["POST", "/services", { name: "bot", kind: "bot" }],
      ["PATCH", `/services/${services[0]?.id}`, { name: "Pris" }],
      ["DELETE", `/services/${services[0]?.id}`, { confirm: "site" }],
      ["PUT", `/team/${other.id}`, { role: "gerant" }],
      ["DELETE", `/team/${other.id}`],
      ["POST", "/transfer", { owner: other.id }],
      ["POST", "/restore"],
      ["POST", "/purge", { confirm: "Complot" }],
    ];
    for (const [method, path, body] of attempts) {
      const [hidden, missing] = [
        await send(other, method, `/${id}${path}`, body),
        await send(other, method, `/${GHOST}${path}`, body),
      ];
      expect(hidden.status).toBe(REFUSED.hidden);
      expect(await hidden.text()).toBe(await missing.text());
    }
    expect((await other.get(`/api/projects/${id}`)).status).toBe(404);
    expect((await list(other)).some((project) => project.id === id)).toBe(false);
    for (const allowed of [reader, admin]) expect((await read(allowed, id)).project.name).toBe("Complot");
  });

  it("reste caché dans le journal pour qui n'a que le droit de lire le journal", async () => {
    const [owner, auditor, admin] = [await signIn(), await signIn(), await signIn("admonce")];
    await env.DB.prepare("INSERT INTO member_permissions VALUES (?, 'activity.view', 1)").bind(auditor.id).run();
    const { id } = await create(owner, { name: "Complot", private: true });
    const journal = async (who: Person) =>
      ((await (await who.get("/api/activity")).json()) as { activity: Activity[] }).activity[0];
    expect(await journal(auditor)).toMatchObject({ projectId: null, projectName: null, detail: { hidden: true } });
    expect(await journal(admin)).toMatchObject({ projectId: id, projectName: "Complot" });
    await send(owner, "DELETE", `/${id}`);
    await send(owner, "POST", `/${id}/purge`, { confirm: "Complot" });
    expect(JSON.stringify(await journal(auditor))).not.toContain("Complot");
    expect(await journal(admin)).toMatchObject({ action: "project.purge", projectName: "Complot" });
  });
});

describe("équipe", () => {
  it("on ne touche ni au propriétaire ni à son propre rôle, mais on peut partir", async () => {
    const [owner, manager] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    await join(owner, id, manager, "gerant");
    const demote = await send(manager, "PUT", `/${id}/team/${owner.id}`, { role: "lecteur" });
    expect(await errorOf(demote)).toBe("owner_protected");
    expect(await errorOf(await send(manager, "DELETE", `/${id}/team/${owner.id}`))).toBe("owner_protected");
    const self = await send(manager, "PUT", `/${id}/team/${manager.id}`, { role: "contributeur" });
    expect(await errorOf(self)).toBe("own_rights");
    expect((await send(manager, "DELETE", `/${id}/team/${manager.id}`)).status).toBe(200);
    expect((await send(manager, "PATCH", `/${id}`, { description: "x" })).status).toBe(403);
  });

  it("refuse une personne inconnue et un rôle inventé", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    expect((await send(owner, "PUT", `/${id}/team/99999`, { role: "lecteur" })).status).toBe(404);
    expect((await send(owner, "PUT", `/${id}/team/${other.id}`, { role: "proprietaire" })).status).toBe(400);
  });

  it("céder un projet demande un membre de l'équipe qui a encore de la place", async () => {
    const [owner, heir] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    const give = () => send(owner, "POST", `/${id}/transfer`, { owner: heir.id });
    expect((await give()).status).toBe(404);
    await join(owner, id, heir, "lecteur");
    await env.DB.prepare("UPDATE members SET project_limit = 0 WHERE id = ?").bind(heir.id).run();
    expect(await errorOf(await give())).toBe("limit_reached");
    await env.DB.prepare("UPDATE members SET project_limit = 1 WHERE id = ?").bind(heir.id).run();
    expect((await give()).status).toBe(200);
    const { team } = await read(heir, id);
    expect(team.map(({ id: member, role }) => [member, role])).toEqual([
      [heir.id, "proprietaire"],
      [owner.id, "gerant"],
    ]);
  });
});

describe("corbeille", () => {
  it("garde le projet et son adresse 7 jours, pour son propriétaire seulement", async () => {
    const [owner, reader] = [await signIn(), await signIn()];
    const { id } = await create(owner, { services: [{ ...SITE, subdomain: "wiki" }] });
    await join(owner, id, reader, "gerant");
    await send(owner, "DELETE", `/${id}`);
    expect((await reader.get(`/api/projects/${id}`)).status).toBe(404);
    expect((await send(owner, "PATCH", `/${id}`, { name: "Non" })).status).toBe(403);
    const claim = () => send(reader, "POST", "", { name: "Wiki", services: [{ ...SITE, subdomain: "wiki" }] });
    await age(id, 6);
    expect(await errorOf(await claim())).toBe("subdomain_taken");
    expect((await send(owner, "POST", `/${id}/restore`)).status).toBe(200);
    expect((await read(reader, id)).project).toMatchObject({
      deletedAt: null,
      role: "gerant",
      services: [{ subdomain: "wiki" }],
    });

    await send(owner, "DELETE", `/${id}`);
    await age(id, 7.1);
    expect((await send(owner, "POST", `/${id}/restore`)).status).toBe(404);
    expect((await claim()).status).toBe(201);
  });

  it("n'efface pour de bon que depuis la corbeille, avec le nom exact", async () => {
    const owner = await signIn();
    const { id } = await create(owner);
    const purge = (confirm?: string) => send(owner, "POST", `/${id}/purge`, { confirm });
    expect((await purge("Gazette")).status).toBe(400);
    await send(owner, "DELETE", `/${id}`);
    expect((await purge()).status).toBe(400);
    expect((await purge("gazette")).status).toBe(400);
    expect((await purge("Gazette")).status).toBe(200);
    expect(await env.DB.prepare("SELECT 1 FROM projects WHERE id = ?").bind(id).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM project_members WHERE project_id = ?").bind(id).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM services WHERE project_id = ?").bind(id).first()).toBeNull();
  });
});

describe("journal et protections", () => {
  it("raconte chaque changement, refus compris", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    const { id } = await create(owner);
    await join(owner, id, other, "lecteur");
    await send(other, "DELETE", `/${id}`);
    await send(owner, "PATCH", `/${id}`, { name: "Forge" });
    await send(owner, "DELETE", `/${id}`);
    const { results } = await env.DB.prepare(
      "SELECT actor_id, action, outcome FROM audit_log WHERE project_id = ? ORDER BY id",
    )
      .bind(id)
      .all();
    expect(results.map((row) => Object.values(row))).toEqual([
      [owner.id, "project.create", "ok"],
      [owner.id, "project.team.set", "ok"],
      [other.id, "project.trash", "refused"],
      [owner.id, "project.update", "ok"],
      [owner.id, "project.trash", "ok"],
    ]);
  });

  it("de deux changements simultanés, celui qui repose sur un état dépassé est refusé", async () => {
    const owner = await signIn();
    const { id } = await create(owner);
    const answers = await Promise.all(
      Array.from({ length: 4 }, (_, i) => send(owner, "PATCH", `/${id}`, { name: `Nom ${i}` })),
    );
    const won = answers.filter((answer) => answer.status === 200).length;
    expect(answers.every((answer) => [200, 409].includes(answer.status))).toBe(true);
    const row = await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_log WHERE project_id = ? AND action = 'project.update'",
    )
      .bind(id)
      .first<{ n: number }>();
    expect(row?.n).toBe(won);
  });

  it("refuse le changement de quelqu'un qui vient de perdre ses droits", async () => {
    const [owner, admin, chief] = [await signIn(), await signIn("admonce"), await signIn("fullonce")];
    const { id } = await create(owner);
    const before = await findMember(env.DB, FOUNDERS, admin.id);
    if (!before) throw new Error("membre absent");
    expect((await chief.change(admin.id, { role: "utilisateur" })).status).toBe(200);
    await expect(updateProject(env.DB, before, id, { name: "Pris" })).rejects.toThrow("conflict");
    await expect(createProject(env.DB, before, parseProjectInput({ name: "Neuf", services: [SITE] }))).rejects.toThrow(
      "conflict",
    );
    expect((await read(owner, id)).project.name).toBe("Gazette");
  });

  it("refuse toute modification sans connexion, sans jeton ou depuis un sous-domaine", async () => {
    const [owner, heir] = [await signIn(), await signIn()];
    const project = await create(owner);
    const { id } = project;
    const routes: [string, string, unknown?][] = [
      ["POST", "", { name: "Gazette", services: [SITE] }],
      ["POST", `/${id}/services`, { name: "bot", kind: "bot" }],
      ["PATCH", serviceOf(project), { name: "Pris" }],
      ["DELETE", serviceOf(project), { confirm: "site" }],
      ["PATCH", `/${id}`, { name: "Pris" }],
      ["DELETE", `/${id}`],
      ["POST", `/${id}/restore`],
      ["POST", `/${id}/purge`, { confirm: "Gazette" }],
      ["POST", `/${id}/transfer`, { owner: heir.id }],
      ["PUT", `/${id}/team/${heir.id}`, { role: "gerant" }],
      ["DELETE", `/${id}/team/${heir.id}`],
    ];
    const { Cookie, "X-CSRF-Token": token } = owner.headers;
    for (const [method, path, body] of routes) {
      const attempt = (headers: Record<string, string>) =>
        call(`/api/projects${path}`, { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) });
      expect((await attempt({ Origin: ORIGIN, "X-CSRF-Token": token })).status).toBe(401);
      expect(await errorOf(await attempt({ Origin: ORIGIN, Cookie }))).toBe("csrf_refused");
      const sibling = { Cookie, "X-CSRF-Token": token, Origin: "https://gazette.royaume.test" };
      expect(await errorOf(await attempt(sibling))).toBe("origin_refused");
    }
    expect((await read(owner, id)).project.name).toBe("Gazette");
  });
});
