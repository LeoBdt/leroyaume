// Mise en ligne : un site cassé doit toujours être ramené à la version précédente.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSite, deploy, waitUntilHealthy } from "../../scripts/deploy.mjs";

function world({ broken = [], fails = null } = {}) {
  const calls = [];
  let active = "v1";
  const step = (name, result) => async () => {
    calls.push(name);
    if (fails === name) throw new Error(`${name} refusé`);
    return result?.();
  };
  const steps = {
    log: () => {},
    activeVersion: async () => active,
    migrate: step("migrate"),
    uploadCandidate: step("upload", () => "candidate"),
    route: async (versions) => {
      calls.push(`route ${versions.join("+")}`);
      active = versions[0];
    },
    publish: step("publish", () => {
      active = "v2";
    }),
    verify: async (version) => {
      calls.push(`verify ${version}`);
      if (broken.includes(version)) throw new Error("site cassé");
    },
  };
  return { calls, steps, active: () => active };
}

const TRIAL = ["migrate", "upload", "route v1+candidate", "verify candidate", "route v1"];

test("contrôle la candidate, puis publie et contrôle le site public", async () => {
  const { steps, calls } = world();
  assert.deepEqual(await deploy(steps), { ok: true, version: "v2" });
  assert.deepEqual(calls, [...TRIAL, "publish", "verify v2"]);
});

test("ne publie jamais une candidate cassée", async () => {
  const { steps, calls, active } = world({ broken: ["candidate"] });
  assert.deepEqual(await deploy(steps), { ok: false, failure: "site cassé", published: false });
  assert.deepEqual(calls, TRIAL);
  assert.equal(active(), "v1");
});

test("remet la version précédente si le site public échoue après publication", async () => {
  const { steps, calls, active } = world({ broken: ["v2"] });
  assert.deepEqual(await deploy(steps), { ok: false, failure: "site cassé", published: true });
  assert.deepEqual(calls, [...TRIAL, "publish", "verify v2", "route v1", "verify v1"]);
  assert.equal(active(), "v1");
});

test("garde la version en ligne si la publication est refusée", async () => {
  const { steps, active } = world({ fails: "publish" });
  assert.equal((await deploy(steps)).ok, false);
  assert.equal(active(), "v1");
});

test("n'envoie rien si la migration échoue", async () => {
  const { steps, calls } = world({ fails: "migrate" });
  await assert.rejects(deploy(steps), /migrate refusé/);
  assert.deepEqual(calls, ["migrate"]);
});

test("signale l'échec si la version précédente ne répond pas non plus", async () => {
  await assert.rejects(deploy(world({ broken: ["v1", "v2"] }).steps), /site cassé/);
});

const CSP = { "Content-Security-Policy": "default-src 'self'" };
function site(overrides = {}) {
  const routes = {
    "GET /api/health": () => Response.json({ ok: true, version: "v2" }),
    "GET /": () => new Response('<script type="module" src="/assets/a.js"></script>', { headers: CSP }),
    "GET /assets/a.js": () => new Response("", { headers: { "Content-Type": "text/javascript" } }),
    "GET /api/members": () => new Response("", { status: 401 }),
    "POST /api/health": () => new Response("", { status: 403 }),
    ...overrides,
  };
  return async (url, init) => routes[`${init.method ?? "GET"} ${new URL(url).pathname}`]();
}

test("accepte un site sain", () => checkSite("https://royaume.test", "v2", site()));

const FAULTS = {
  "erreur serveur": { "GET /api/health": () => new Response("", { status: 500 }) },
  "base muette": { "GET /api/health": () => Response.json({ ok: false, version: "v2" }) },
  "ancienne version": { "GET /api/health": () => Response.json({ ok: true, version: "v1" }) },
  "page sans interface": { "GET /": () => new Response("vide", { headers: CSP }) },
  "en-têtes absents": { "GET /": () => new Response('<script src="/assets/a.js"></script>') },
  "script remplacé par la page": {
    "GET /assets/a.js": () => new Response("", { headers: { "Content-Type": "text/html" } }),
  },
  "membres lisibles sans connexion": { "GET /api/members": () => Response.json({ members: [] }) },
  "origine non contrôlée": { "POST /api/health": () => new Response("", { status: 200 }) },
};
for (const [label, overrides] of Object.entries(FAULTS)) {
  test(`refuse un site défaillant : ${label}`, () =>
    assert.rejects(checkSite("https://royaume.test", "v2", site(overrides))));
}

test("exige plusieurs contrôles réussis de suite", async () => {
  const results = [true, false, true, true, true];
  let count = 0;
  await waitUntilHealthy(
    async () => {
      if (!results[count++]) throw new Error("instable");
    },
    { delay: 0, required: 3 },
  );
  assert.equal(count, 5);
});
