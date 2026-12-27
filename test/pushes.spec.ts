import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verdict } from "../src/core/github-push";
import { changesService, cleanWatch } from "../src/core/project-rules";
import { advanceDue } from "../src/core/pushes";
import { githubKey } from "../src/http/github";
import { hostAccess } from "../src/http/hosts";
import { call, FOUNDERS, signIn } from "./helpers";
import { create, deploy, fakeRailway, giveAccount, history, type Made, type Person, REPOSITORY, send } from "./railway";

const commit = (letter: string) => letter.repeat(40);
const [OLD, NEW, NEWER] = [commit("a"), commit("b"), commit("c")];

/** Faux GitHub : une branche, ses workflows, et les droits que l'installation accorde. */
const github = {
  head: NEW as string | null,
  workflows: true,
  suites: [] as { status: string; conclusion: string | null; head_branch: string }[],
  checks: true,
  private: false,
  compare: { status: "ahead", files: [] as { filename: string; previous_filename?: string }[] },
  down: false,
  opened: 0,
  closed: 0,
};
const suite = (conclusion: string | null, branch = "main") => ({
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  head_branch: branch,
});

async function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (github.down) return new Response(null, { status: 502 });
  if (pathname.endsWith("/access_tokens")) {
    const { permissions, repository_ids: only } = (await request.json()) as {
      permissions: Record<string, string>;
      repository_ids: number[];
    };
    // Un accès demandé ne vaut jamais que pour ce dépôt, et en lecture.
    expect(only).toEqual([1]);
    expect(Object.values(permissions)).toEqual(["read"]);
    if (permissions.checks && !github.checks) return new Response("{}", { status: 422 });
    github.opened++;
    return Response.json({ token: `jeton-${Object.keys(permissions)[0]}` }, { status: 201 });
  }
  if (pathname === "/installation/token") {
    github.closed++;
    return new Response(null, { status: 204 });
  }
  if (pathname.includes("/branches/")) {
    return github.head ? Response.json({ commit: { sha: github.head } }) : new Response("{}", { status: 404 });
  }
  if (pathname.endsWith("/.github/workflows")) {
    return github.workflows ? Response.json([{ name: "ci.yml" }]) : new Response("{}", { status: 404 });
  }
  if (pathname.endsWith("/check-suites")) {
    const allowed = !github.private || request.headers.get("Authorization") === "Bearer jeton-checks";
    return allowed ? Response.json({ check_suites: github.suites }) : new Response("{}", { status: 403 });
  }
  if (pathname.includes("/compare/")) return Response.json(github.compare);
  throw new Error(`demande imprévue : ${pathname}`);
}

async function sign(body: string, secret: string) {
  const encode = (text: string) => new TextEncoder().encode(text);
  const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encode(body)));
  return `sha256=${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
async function announce(event: string, content: object, change: Record<string, string> = {}) {
  const body = JSON.stringify(content);
  const signature = await sign(body, env.GITHUB_WEBHOOK_SECRET);
  return call("/api/github/webhook", {
    method: "POST",
    headers: { "X-GitHub-Event": event, "X-Hub-Signature-256": signature, ...change },
    body,
  });
}
const pushed = (after = NEW, change: object = {}) =>
  announce("push", {
    ref: "refs/heads/main",
    after,
    deleted: false,
    repository: { id: 1 },
    installation: { id: 7 },
    ...change,
  });
const ciDone = (sha = NEW) =>
  announce("check_suite", { action: "completed", repository: { id: 1 }, check_suite: { head_sha: sha } });

const waiting = () =>
  env.DB.prepare("SELECT * FROM pushes").first<{ state: string; reason: string; next_at: number }>();
/** Attend que le travail lancé après la réponse soit fini. */
const settled = () =>
  vi.waitFor(async () => {
    const row = await waiting();
    if (row && row.state === "waiting" && row.reason === null) throw new Error("pas encore");
  });
/** Une minute passe : la tâche régulière reprend ce qui attend. */
async function minute(age = 0) {
  await env.DB.prepare("UPDATE pushes SET next_at = 0, pushed_at = pushed_at - ?").bind(age).run();
  await advanceDue(env.DB, githubKey(env), hostAccess(env), FOUNDERS);
}

let railway: ReturnType<typeof fakeRailway>;
let owner: Person;
/** Un projet en ligne au commit `OLD`. */
async function online(change: object = {}, services = 1): Promise<Made> {
  const project = await create(owner, change);
  for (let index = 0; index < services; index++) expect((await deploy(owner, project, index)).status).toBe(200);
  for (const run of railway.runs) run.commit = OLD;
  railway.status = "SUCCESS";
  await history(owner, project);
  railway.sent.length = 0;
  return project;
}
const launched = () =>
  railway.sent
    .filter(({ query }) => query.includes("serviceInstanceDeployV2("))
    .map(({ variables }) => variables.commit as string | null);

let complaints: unknown[][];
beforeEach(async () => {
  complaints = [];
  vi.spyOn(console, "error").mockImplementation((...line) => complaints.push(line));
  await env.DB.prepare("DELETE FROM projects").run();
  Object.assign(github, {
    head: NEW,
    workflows: true,
    suites: [suite("success")],
    checks: true,
    private: false,
    compare: { status: "ahead", files: [] },
    down: false,
    opened: 0,
    closed: 0,
  });
  railway = fakeRailway();
  railway.elsewhere = answer;
  owner = await signIn();
  await giveAccount(owner.id);
});
afterEach(() => vi.restoreAllMocks());

describe("annonce de GitHub", () => {
  it("n'est écoutée que signée, et ne dit jamais si le dépôt est connu", async () => {
    await online();
    for (const signature of ["", "sha256=", `sha256=${"0".repeat(64)}`, await sign("autre contenu", "secret")]) {
      expect((await pushed(NEW)).status).toBe(202);
      await settled();
      const before = railway.sent.length;
      const refused = await announce("push", {}, { "X-Hub-Signature-256": signature });
      expect([refused.status, await refused.text()]).toEqual([401, ""]);
      expect(railway.sent).toHaveLength(before);
    }
    const [known, unknown] = [await pushed(NEW), await pushed(NEW, { repository: { id: 999 } })];
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()]);
    await settled();
  });

  it("n'ouvre aucune autre route sans origine ni session", async () => {
    for (const path of ["/api/github/webhook/", "/api/github/refresh", "/api/projects"]) {
      expect((await call(path, { method: "POST", body: "{}" })).status).toBe(403);
    }
  });

  it("ignore une autre branche, une étiquette, une branche effacée et un projet qui n'en veut pas", async () => {
    const project = await online();
    for (const change of [{ ref: "refs/heads/essai" }, { ref: "refs/tags/v1" }, { deleted: true }, { after: "x" }]) {
      await pushed(NEW, change);
      expect(await waiting()).toBeNull();
    }
    expect((await send(owner, "PATCH", `/${project.id}`, { autoDeploy: false })).status).toBe(200);
    await pushed();
    expect(await waiting()).toBeNull();
    expect(launched()).toEqual([]);
  });
});

describe("déployer un push", () => {
  it("met en ligne le commit que la CI a contrôlé, une seule fois, et rend chaque accès", async () => {
    const project = await online();
    await pushed();
    await vi.waitFor(() => expect(launched()).toEqual([NEW]));
    await vi.waitFor(async () => expect(await waiting()).toBeNull());
    // La même annonce rejouée ne redéploie rien.
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toBeNull());
    expect(launched()).toEqual([NEW]);
    expect(github.opened).toBeGreaterThan(0);
    expect(github.closed).toBe(github.opened);
    const { deployments } = (await history(owner, project)) as unknown as { deployments: object[] };
    expect(deployments[0]).toMatchObject({ commit: NEW, pushed: true, actorName: null });
  });

  it("coupe le déploiement automatique de l'hébergeur avant chaque lancement", async () => {
    await online();
    await pushed();
    await vi.waitFor(() => expect(launched()).toHaveLength(1));
    const { query = "", variables } = railway.last("serviceInstanceDeployV2") ?? {};
    expect(query.indexOf("serviceInstanceAutoDeployUpdate(")).toBeLessThan(query.indexOf("serviceInstanceDeployV2("));
    expect(variables?.auto).toMatchObject({ enabled: false });
  });

  it("attend la fin de la CI, puis part dès que GitHub l'annonce", async () => {
    const project = await online();
    github.suites = [suite("success"), suite(null)];
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ state: "waiting", reason: "ci" }));
    expect(launched()).toEqual([]);
    expect(await history(owner, project)).toMatchObject({ push: { commit: NEW, state: "waiting", reason: "ci" } });
    github.suites = [suite("success"), suite("success")];
    await ciDone();
    await vi.waitFor(() => expect(launched()).toEqual([NEW]));
  });

  it("ne déploie pas une CI en échec, le dit, et repart si elle est relancée avec succès", async () => {
    const project = await online();
    github.suites = [suite("failure"), suite(null)];
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ state: "blocked", reason: "ci_failed" }));
    await minute();
    expect(launched()).toEqual([]);
    expect(await history(owner, project)).toMatchObject({ push: { state: "blocked", reason: "ci_failed" } });
    const line = await env.DB.prepare("SELECT outcome, detail FROM audit_log WHERE action = 'project.push'").first();
    expect(line).toMatchObject({
      outcome: "failed",
      detail: JSON.stringify({ commit: NEW.slice(0, 7), reason: "ci_failed" }),
    });
    github.suites = [suite("success")];
    await ciDone();
    await vi.waitFor(() => expect(launched()).toEqual([NEW]));
  });

  it("laisse le temps à un workflow de démarrer, et n'attend rien sans workflow ou sans l'option", async () => {
    const project = await online();
    github.suites = [];
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ reason: "ci" }));
    await minute(60_000);
    expect(launched()).toEqual([]);
    await minute(180_000);
    expect(launched()).toEqual([NEW]);

    github.workflows = false;
    github.head = NEWER;
    await history(owner, project);
    await pushed(NEWER);
    await vi.waitFor(() => expect(launched()).toEqual([NEW, NEWER]));

    github.workflows = true;
    github.suites = [suite("failure")];
    github.head = commit("d");
    await history(owner, project);
    await send(owner, "PATCH", `/${project.id}`, { waitCi: false });
    await pushed(commit("d"));
    await vi.waitFor(() => expect(launched()).toHaveLength(3));
  });

  it("abandonne une CI qui n'en finit pas", async () => {
    await online();
    github.suites = [suite(null)];
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ reason: "ci" }));
    await minute(121 * 60_000);
    expect(await waiting()).toMatchObject({ state: "blocked", reason: "ci_timeout" });
    expect(launched()).toEqual([]);
  });

  it("ne déploie jamais sans savoir quand la CI d'un dépôt privé lui est fermée", async () => {
    await online();
    Object.assign(github, { checks: false, private: true });
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ state: "waiting", reason: "ci_closed" }));
    expect(launched()).toEqual([]);
    // Dès que l'accès est accepté, le passage suivant suffit.
    github.checks = true;
    await minute();
    expect(launched()).toEqual([NEW]);
  });

  it("va toujours au dernier commit, même si son annonce s'est perdue", async () => {
    await online();
    github.head = NEWER;
    await pushed(NEW);
    await vi.waitFor(() => expect(launched()).toEqual([NEWER]));
  });

  it("attend la fin du déploiement en cours et une panne passagère, mais pas un refus", async () => {
    const project = await online();
    railway.status = "BUILDING";
    await deploy(owner, project);
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ state: "waiting", reason: "deploying" }));
    railway.status = "SUCCESS";
    await history(owner, project);
    github.down = true;
    await minute();
    expect(await waiting()).toMatchObject({ state: "waiting", reason: "github_unavailable" });
    github.down = false;
    railway.refuse = { serviceInstanceDeployV2: "Free plan resource provision limit exceeded" };
    await minute();
    expect(await waiting()).toMatchObject({ state: "blocked", reason: "host_refused" });
    // Une personne qui redéploie efface ce qui était resté bloqué.
    railway.refuse = {};
    expect((await deploy(owner, project)).status).toBe(200);
    expect(await waiting()).toBeNull();
  });

  it("laisse tranquille un service arrêté ou jamais déployé", async () => {
    const services = [
      { name: "site", kind: "site", subdomain: null },
      { name: "bot", kind: "bot" },
    ];
    const project = await online({ services });
    expect((await send(owner, "POST", `/${project.id}/services/${project.services[0]?.id}/stop`)).status).toBe(200);
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toBeNull());
    expect(launched()).toEqual([]);
  });

  it("s'arrête quand le propriétaire est suspendu", async () => {
    await online();
    await env.DB.prepare("UPDATE members SET suspended_at = 1 WHERE id = ?").bind(owner.id).run();
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ state: "blocked", reason: "forbidden" }));
    expect(launched()).toEqual([]);
  });

  it("ne met ni clé, ni jeton, ni signature dans la base, les réponses ou la console", async () => {
    const project = await online();
    github.down = true;
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toMatchObject({ reason: "github_unavailable" }));
    const seen = [JSON.stringify(complaints), JSON.stringify(await history(owner, project))];
    for (const table of ["pushes", "deployments", "audit_log"]) {
      seen.push(JSON.stringify((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results));
    }
    expect(complaints.length).toBeGreaterThan(0);
    for (const secret of [env.GITHUB_WEBHOOK_SECRET, env.GITHUB_PRIVATE_KEY, "jeton-", "acces-de-", REPOSITORY]) {
      expect(seen.join()).not.toContain(secret);
    }
  });
});

describe("dossiers surveillés", () => {
  const services = [
    { name: "site", kind: "site", subdomain: null, watch: "apps/web, packages/commun" },
    { name: "api", kind: "api", subdomain: null, watch: "apps/api" },
    { name: "tout", kind: "bot" },
  ];

  it("ne redéploie que les services touchés depuis leur dernière version en ligne", async () => {
    await online({ services }, 3);
    github.compare.files = [{ filename: "packages/commun/index.ts" }];
    await pushed();
    await vi.waitFor(async () => expect(await waiting()).toBeNull());
    expect(launched()).toEqual([NEW, NEW]);
    const [site, , tout] = railway.runs;
    expect(railway.runs.slice(3).map(({ service }) => service)).toEqual([site?.service, tout?.service]);
  });

  it("redéploie tout s'il ne peut pas savoir ce qui a changé, deux services à la fois", async () => {
    await online({ services }, 3);
    github.compare.status = "diverged";
    await pushed();
    await vi.waitFor(() => expect(launched()).toHaveLength(2));
    await vi.waitFor(async () => expect((await waiting())?.next_at).toBeLessThan(Date.now() + 60_000));
    await minute();
    expect(launched()).toHaveLength(3);
    expect(await waiting()).toBeNull();
  });

  it("se compare par dossier entier, et refuse un chemin qui sort du dépôt", () => {
    expect(changesService("apps/web", ["apps/website/a.ts"])).toBe(false);
    expect(changesService("apps/web, package.json", ["package.json"])).toBe(true);
    expect(changesService("", [])).toBe(true);
    expect(cleanWatch(" /apps/web/** , apps/web, packages/a/ ")).toBe("apps/web, packages/a");
    for (const wrong of ["../secret", "a, b c", ".", Array.from({ length: 11 }, (_, i) => `d${i}`).join(), 4]) {
      expect(cleanWatch(wrong)).toBeNull();
    }
  });
});

describe("avis de la CI", () => {
  it("suit les règles de Railway", () => {
    const say = (...conclusions: (string | null)[]) => verdict(conclusions.map((conclusion) => suite(conclusion)));
    expect(say()).toBe("soon");
    expect(say("success", null)).toBe("running");
    expect(say("failure", null)).toBe("failed");
    expect(say("skipped", "neutral")).toBe("ok");
    expect(say("cancelled")).toBe("failed");
    expect(say("cancelled", "success")).toBe("ok");
  });
});
