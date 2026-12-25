// Met en ligne un environnement sans jamais montrer une version cassée aux visiteurs.
// Usage : node scripts/deploy.mjs preprod|production
import { execFileSync } from "node:child_process";
import https from "node:https";
import { setTimeout as sleep } from "node:timers/promises";

const TARGETS = {
  preprod: { worker: "royaume-preprod", origin: "https://preprod.leroyaume.fun" },
  production: { worker: "royaume", origin: "https://leroyaume.fun" },
};

/**
 * Enchaînement de la mise en ligne. Les accès extérieurs sont passés en paramètre pour être testables.
 *
 * 1. La nouvelle version est installée à côté de l'ancienne, sans aucun visiteur, et contrôlée.
 * 2. Elle n'est ouverte au public que si ce contrôle réussit.
 * 3. Le site public est contrôlé à son tour ; en cas d'échec, l'ancienne version est remise.
 */
export async function deploy({ activeVersion, migrate, uploadCandidate, route, publish, verify, log }) {
  const previous = await activeVersion();
  if (previous === null) throw new Error("aucune version en ligne : la toute première se fait avec `cf deploy`");
  log(`Version en ligne : ${previous}`);
  // Si la migration échoue, on s'arrête ici : le code en ligne n'a pas bougé.
  await migrate();

  const candidate = await uploadCandidate();
  log(`Version candidate : ${candidate}, contrôle sans visiteurs`);
  try {
    await route([previous, candidate]);
    await verify(candidate, { candidate: true });
  } catch (error) {
    log(`Échec du contrôle : ${error.message}`);
    await route([previous]);
    log("La candidate est écartée. Les visiteurs n'ont rien vu.");
    return { ok: false, failure: error.message, published: false };
  }
  await route([previous]);

  try {
    await publish();
    const current = await activeVersion();
    if (current === previous) throw new Error("aucune nouvelle version n'a été publiée");
    log(`Version publiée : ${current}`);
    await verify(current, { candidate: false });
    log("Site public contrôlé.");
    return { ok: true, version: current };
  } catch (error) {
    log(`Échec après publication : ${error.message}`);
    await route([previous]);
    await verify(previous, { candidate: false });
    log(`Version ${previous} rétablie et contrôlée.`);
    return { ok: false, failure: error.message, published: true };
  }
}

/** Requête sur une connexion neuve : une connexion réutilisée tombe toujours sur la même machine de Cloudflare. */
export function freshRequest(url, { method = "GET", headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const call = https.request(url, { method, headers, agent: false, timeout: 8000 }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () =>
        resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers })),
      );
    });
    call.on("timeout", () => call.destroy(new Error("le site ne répond pas à temps")));
    call.on("error", reject);
    call.end();
  });
}

/** Lève une erreur si le site ne sert pas correctement la version attendue. */
export async function checkSite(origin, version, request = freshRequest, headers = {}) {
  const get = (path, init) => request(origin + path, { ...init, headers });
  const expect = (condition, message) => {
    if (!condition) throw new Error(message);
  };

  const health = await get("/api/health");
  expect(health.status === 200, `/api/health répond ${health.status}`);
  const state = await health.json();
  expect(state.ok === true, "la base de données ne répond pas");
  expect(state.version === version, "une autre version répond encore");

  const page = await get("/");
  expect(page.status === 200, `la page d'accueil répond ${page.status}`);
  const csp = page.headers.get("Content-Security-Policy") ?? "";
  expect(
    csp.includes("default-src 'self'") && !csp.includes("unsafe-inline"),
    "politique de contenu absente ou affaiblie",
  );
  const script = (await page.text()).match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
  expect(script, "la page d'accueil ne charge pas l'interface");
  const asset = await get(script);
  expect(asset.status === 200, `le script de l'interface répond ${asset.status}`);
  expect((asset.headers.get("Content-Type") ?? "").includes("javascript"), "le script de l'interface est introuvable");

  const members = await get("/api/members");
  expect(members.status === 401, `les membres sont lisibles sans connexion (${members.status})`);

  const forged = await get("/api/health", { method: "POST" });
  expect(forged.status === 403, "une modification sans origine n'est pas refusée");
}

/**
 * Attend une série de contrôles réussis. Une bascule met jusqu'à une minute à arriver partout, et les deux
 * versions répondent en mélange pendant ce temps : un seul contrôle réussi ne prouve rien.
 */
export async function waitUntilHealthy(check, { attempts = 40, delay = 2000, required = 8 } = {}) {
  let streak = 0;
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await check();
      if (++streak === required) return;
    } catch (error) {
      streak = 0;
      last = error;
    }
    if (attempt < attempts) await sleep(delay);
  }
  throw last ?? new Error("le site n'est pas resté stable");
}

async function main(name) {
  const target = Object.hasOwn(TARGETS, name) ? TARGETS[name] : null;
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!target) throw new Error("Usage : node scripts/deploy.mjs preprod|production");
  if (!account || !token) throw new Error("CLOUDFLARE_ACCOUNT_ID et CLOUDFLARE_API_TOKEN sont nécessaires");

  const api = async (path, init) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/${target.worker}/${path}`,
      {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15000),
      },
    );
    const body = await response.json();
    if (!body.success) throw new Error(`API Cloudflare : ${body.errors?.map((e) => e.code).join(", ")}`);
    return body.result;
  };
  const pnpm = (...args) => execFileSync("pnpm", args, { stdio: "inherit" });
  const newestVersion = async () => (await api("versions")).items?.[0]?.id;

  const result = await deploy({
    log: (message) => console.log(`[${name}] ${message}`),
    activeVersion: async () => {
      const versions = (await api("deployments")).deployments?.[0]?.versions ?? [];
      return versions.toSorted((a, b) => b.percentage - a.percentage)[0]?.version_id ?? null;
    },
    migrate: () => pnpm("run", `db:migrate:${name}`),
    uploadCandidate: async () => {
      const before = await newestVersion();
      pnpm("exec", "cf", "workers", "versions", "create", "--mode", name);
      const after = await newestVersion();
      if (!after || after === before) throw new Error("la version candidate n'a pas été envoyée");
      return after;
    },
    // La première version reçoit tous les visiteurs, la seconde aucun.
    route: (versions) =>
      api("deployments", {
        method: "POST",
        body: JSON.stringify({
          strategy: "percentage",
          versions: versions.map((id, index) => ({ version_id: id, percentage: index === 0 ? 100 : 0 })),
        }),
      }),
    publish: () => pnpm("exec", "cf", "deploy", "--mode", name),
    verify: (version, { candidate }) => {
      const headers = candidate ? { "Cloudflare-Workers-Version-Overrides": `${target.worker}="${version}"` } : {};
      return waitUntilHealthy(() => checkSite(target.origin, version, freshRequest, headers));
    },
  });
  if (!result.ok) process.exitCode = 1;
}

if (import.meta.main) await main(process.argv[2]);
