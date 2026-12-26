import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIST_SECONDS } from "../src/core/github";
import { sha256 } from "../src/core/sessions";
import { call, errorOf, giveRepositories, ORIGIN, signIn } from "./helpers";

type Person = Awaited<ReturnType<typeof signIn>>;

afterEach(() => vi.restoreAllMocks());

const TOKEN = "jeton-github-de-test";
const repository = (id: number, full_name: string, push = true) => ({
  id,
  full_name,
  private: true,
  default_branch: "main",
  permissions: { pull: true, push },
});

interface Fake {
  token?: unknown;
  installations?: unknown[];
  repositories?: Record<string, unknown[]>;
  apiStatus?: number;
}

/** Faux GitHub : répond comme l'API et note ce qu'on lui envoie. */
function fakeGithub({
  token = { access_token: TOKEN },
  installations = [{ id: 7 }],
  repositories = { 7: [repository(1, "leo/forge")] },
  apiStatus = 200,
}: Fake = {}) {
  const requests: { method: string; url: string; body: string; authorization: string | null }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input as RequestInfo, init as RequestInit);
    const { method, url } = request;
    requests.push({ method, url, body: await request.text(), authorization: request.headers.get("Authorization") });
    if (url.endsWith("/login/oauth/access_token")) return Response.json(token);
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/user")) return Response.json({ id: 42, login: "leo" }, { status: apiStatus });
    const [, installation, page] = url.match(/installations\/(\d+)\/repositories.*[?&]page=(\d+)/) ?? [];
    if (!installation) return Response.json({ total_count: installations.length, installations });
    const start = (Number(page) - 1) * 100;
    return Response.json({ repositories: (repositories[installation] ?? []).slice(start, start + 100) });
  });
  return requests;
}

const start = (who: Person, from: unknown = "/projets/nouveau", headers: Record<string, string> = who.headers) =>
  call("/api/github/connect", { method: "POST", headers, body: JSON.stringify({ from }) });

async function begin(who: Person, from?: string) {
  const response = await start(who, from);
  expect(response.status).toBe(200);
  const url = new URL(((await response.json()) as { url: string }).url);
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  return { url, setCookie, cookie: setCookie.split(";")[0] ?? "", state: url.searchParams.get("state") ?? "" };
}

const finish = (who: Person, cookie: string, query: string) =>
  call(`/api/github/callback?${query}`, { headers: { Cookie: `${who.cookie}; ${cookie}` } });

async function connect(who: Person) {
  const { cookie, state } = await begin(who);
  return (await finish(who, cookie, `code=abc&state=${state}`)).headers.get("Location");
}

const read = async (who: Person) =>
  (await (await who.get("/api/github")).json()) as {
    account: { login: string; complete: boolean; expired: boolean } | null;
    repositories: { name: string }[];
  };
const names = async (who: Person) => (await read(who)).repositories.map(({ name }) => name);

describe("départ vers GitHub", () => {
  it("protège l'échange et ne montre aucun secret", async () => {
    const { url, setCookie, state } = await begin(await signIn());
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/github/callback`);
    const [stored, verifier = ""] = setCookie.replace("__Host-github=", "").split(".");
    expect(stored).toBe(state);
    expect(url.searchParams.get("code_challenge")).toBe(await sha256(verifier));
    expect(url.href).not.toContain("secret-github-de-test");
    expect(url.href).not.toContain(verifier);
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) expect(setCookie).toContain(flag);
    expect(setCookie).not.toContain("Domain");
  });

  it("exige une session, notre origine et le jeton anti-falsification", async () => {
    const who = await signIn();
    for (const [method, path] of [
      ["POST", "/api/github/connect"],
      ["POST", "/api/github/refresh"],
      ["DELETE", "/api/github"],
    ] as const) {
      const attempt = async (headers: Record<string, string>) => {
        const body = method === "POST" ? { body: '{"from":"/projets"}' } : {};
        return (await call(path, { method, headers, ...body })).status;
      };
      const { Cookie: _cookie, ...anonymous } = who.headers;
      const { "X-CSRF-Token": _token, ...unproven } = who.headers;
      expect(await attempt(anonymous)).toBe(401);
      expect(await attempt(unproven)).toBe(403);
      expect(await attempt({ ...who.headers, Origin: "https://projet.royaume.test" })).toBe(403);
    }
  });

  it("ne revient que sur une page du site", async () => {
    const who = await signIn();
    for (const from of ["//ailleurs.example", "https://ailleurs.example", "/\\ailleurs", "/a?b=c", "/a;b", "", 3]) {
      expect((await start(who, from)).status).toBe(400);
    }
  });
});

describe("retour de GitHub", () => {
  it("garde la liste, révoque le jeton et ne l'écrit nulle part", async () => {
    const who = await signIn();
    const requests = fakeGithub();
    expect(await connect(who)).toBe("/projets/nouveau?github=ok");
    expect(await read(who)).toMatchObject({
      account: { login: "leo", complete: true, expired: false },
      repositories: [{ id: 1, name: "leo/forge", private: true, defaultBranch: "main" }],
    });
    expect(requests.at(-1)).toMatchObject({ method: "DELETE", body: JSON.stringify({ access_token: TOKEN }) });
    const dump = await env.DB.batch(
      ["github_accounts", "github_repositories", "audit_log"].map((table) => env.DB.prepare(`SELECT * FROM ${table}`)),
    );
    expect(JSON.stringify(dump)).not.toContain(TOKEN);
  });

  it("ne garde que les dépôts où la personne peut écrire, et oublie les précédents", async () => {
    const who = await signIn();
    fakeGithub();
    await connect(who);
    vi.restoreAllMocks();
    fakeGithub({
      installations: [{ id: 7 }, { id: 8, suspended_at: "2026-01-01T00:00:00Z" }, { id: "9/../../x" }],
      repositories: {
        7: [repository(2, "leo/atelier"), repository(3, "guilde/secret", false), repository(4, "leo/.."), null],
        8: [repository(5, "leo/suspendu")],
      },
    });
    await connect(who);
    expect(await names(who)).toEqual(["leo/atelier"]);
  });

  it("signale une application autorisée sur tous les dépôts", async () => {
    const who = await signIn();
    fakeGithub({ installations: [{ id: 7, repository_selection: "selected" }] });
    await connect(who);
    expect(await read(who)).toMatchObject({ account: { allRepositories: false } });
    vi.restoreAllMocks();
    fakeGithub({ installations: [{ id: 7, repository_selection: "all" }] });
    await connect(who);
    expect(await read(who)).toMatchObject({ account: { allRepositories: true } });
  });

  it("lit toutes les pages, et dit quand la liste est coupée", async () => {
    const many = Array.from({ length: 2001 }, (_, index) => repository(index + 1, `leo/depot-${index}`));
    const [who, collector] = [await signIn(), await signIn()];
    fakeGithub({ repositories: { 7: many.slice(0, 150) } });
    await connect(who);
    expect(await read(who)).toMatchObject({ account: { complete: true } });
    expect(await names(who)).toHaveLength(150);
    vi.restoreAllMocks();
    fakeGithub({ repositories: { 7: many } });
    await connect(collector);
    expect(await read(collector)).toMatchObject({ account: { complete: false } });
    expect(await names(collector)).toHaveLength(2000);
  });

  it("refuse un retour qui ne vient pas de cette personne", async () => {
    const [who, other] = [await signIn(), await signIn()];
    const requests = fakeGithub();
    const { cookie, state } = await begin(who);
    const refused = async (response: Response) => expect(response.headers.get("Location")).toMatch(/\?github=expiree$/);
    await refused(await finish(who, cookie, "code=abc&state=autre"));
    await refused(await finish(who, "", `code=abc&state=${state}`));
    await refused(await finish(other, cookie, `code=abc&state=${state}`));
    const anonymous = await call(`/api/github/callback?code=abc&state=${state}`, { headers: { Cookie: cookie } });
    expect(anonymous.headers.get("Location")).toBe("/");
    const cancelled = await finish(who, cookie, `error=access_denied&state=${state}`);
    expect(cancelled.headers.get("Location")).toMatch(/\?github=annulee$/);
    expect(requests).toEqual([]);
    expect((await read(who)).account).toBeNull();
  });

  it("garde l'ancienne liste si GitHub échoue, et révoque quand même le jeton", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["leo/forge"]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fakeGithub({ token: { error: "bad_verification_code" } });
    expect(await connect(who)).toMatch(/\?github=panne$/);
    vi.mocked(globalThis.fetch).mockRestore();
    const requests = fakeGithub({ apiStatus: 500 });
    expect(await connect(who)).toMatch(/\?github=panne$/);
    expect(requests.at(-1)?.method).toBe("DELETE");
    expect(JSON.stringify(log.mock.calls)).not.toContain(TOKEN);
    expect(await names(who)).toEqual(["leo/forge"]);
  });
});

describe("actualisation sans repasser par GitHub", () => {
  const ACCESS = "acces-installation-de-test";
  const owned = (id: number, full_name: string, owner: number) => ({
    ...repository(id, full_name),
    owner: { id: owner },
  });
  const refresh = (who: Person) => call("/api/github/refresh", { method: "POST", headers: who.headers });

  interface App {
    /** Installations par numéro ; `account.id` 1 est la personne. */
    installations: Record<number, Record<string, unknown>>;
    own?: number;
    repositories: Record<number, unknown[]>;
    /** Réponse de GitHub pour chaque « dépôt compte ». */
    rights?: Record<string, unknown>;
    status?: number;
    during?: () => Promise<unknown>;
  }

  /** Faux GitHub vu par l'application. */
  function fakeApp({ installations, own, repositories, rights = {}, status = 200, during }: App) {
    const requests: { method: string; path: string; body: string; authorization: string }[] = [];
    const missing = () => new Response("{}", { status: 404 });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init as RequestInit);
      const { pathname, searchParams } = new URL(request.url);
      const authorization = request.headers.get("Authorization") ?? "";
      requests.push({ method: request.method, path: pathname, body: await request.text(), authorization });
      if (request.method === "DELETE") return new Response(null, { status: 204 });
      if (status !== 200) return new Response("{}", { status });
      if (/^\/users\/[^/]+\/installation$/.test(pathname)) return own ? Response.json(installations[own]) : missing();
      const token = pathname.match(/^\/app\/installations\/(\d+)\/access_tokens$/)?.[1];
      if (token) return Response.json({ token: `${ACCESS}-${token}` }, { status: 201 });
      const installation = pathname.match(/^\/app\/installations\/(\d+)$/)?.[1];
      if (installation) {
        const found = installations[Number(installation)];
        return found ? Response.json(found) : missing();
      }
      if (pathname === "/installation/repositories") {
        await during?.();
        const start = (Number(searchParams.get("page")) - 1) * 100;
        const all = repositories[Number(authorization.split("-").at(-1))] ?? [];
        return Response.json({ repositories: all.slice(start, start + 100) });
      }
      const [, name, login] = pathname.match(/^\/repos\/(.+)\/collaborators\/(.+)\/permission$/) ?? [];
      const right = rights[`${name} ${login}`];
      return right ? Response.json(right) : missing();
    });
    return requests;
  }
  const mine = { id: 7, account: { id: 1, login: "compte" }, repository_selection: "selected" };
  const guild = { id: 8, account: { id: 99, login: "guilde" }, repository_selection: "selected" };
  const right = (permission: string, id = 1) => ({ permission, user: { id } });
  const know = (who: Person, installation: number) =>
    env.DB.prepare("UPDATE github_repositories SET installation_id = ? WHERE member_id = ?")
      .bind(installation, who.id)
      .run();

  it("relit les dépôts de son propre compte, même après 24 heures, et rend l'accès", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["compte/ancien"], 1);
    const requests = fakeApp({
      installations: { 7: mine },
      own: 7,
      repositories: { 7: [owned(1, "compte/forge", 1), owned(2, "autre/intrus", 5), null] },
    });
    expect((await refresh(who)).status).toBe(200);
    expect(await read(who)).toMatchObject({ account: { expired: false }, repositories: [{ name: "compte/forge" }] });
    const asked = requests.find(({ path }) => path.endsWith("/access_tokens"));
    expect(JSON.parse(asked?.body ?? "")).toEqual({ permissions: { metadata: "read" } });
    expect(requests.at(-1)).toMatchObject({ method: "DELETE", authorization: `Bearer ${ACCESS}-7` });
    const audit = "SELECT detail FROM audit_log WHERE actor_id = ? AND action = 'github.refresh'";
    expect(await env.DB.prepare(audit).bind(who.id).first()).toEqual({ detail: '{"repositories":1}' });
    const dump = await env.DB.batch(
      ["github_accounts", "github_repositories", "audit_log"].map((table) => env.DB.prepare(`SELECT * FROM ${table}`)),
    );
    expect(JSON.stringify(dump)).not.toContain(ACCESS);
  });

  it("dans une organisation, ne garde que ce que GitHub confirme pour ce compte", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["guilde/ancien"]);
    await know(who, 8);
    fakeApp({
      installations: { 8: guild },
      repositories: {
        8: ["ecrit", "gere", "lit", "retire", "homonyme"].map((name, i) => owned(i + 1, `guilde/${name}`, 99)),
      },
      rights: {
        "guilde/ecrit compte": right("write"),
        "guilde/gere compte": right("admin"),
        "guilde/lit compte": right("read"),
        "guilde/homonyme compte": right("admin", 666),
      },
    });
    expect((await refresh(who)).status).toBe(200);
    expect(await names(who)).toEqual(["guilde/ecrit", "guilde/gere"]);
  });

  it("n'accepte pas l'installation de quelqu'un qui a repris son ancien nom", async () => {
    const who = await signIn();
    await giveRepositories(who.id, []);
    const requests = fakeApp({
      installations: { 9: { ...mine, id: 9, account: { id: 666, login: "compte" } } },
      own: 9,
      repositories: { 9: [owned(1, "compte/secret", 666)] },
    });
    expect(await errorOf(await refresh(who))).toBe("github_reconnect");
    expect(requests.some(({ path }) => path.endsWith("/access_tokens"))).toBe(false);
  });

  it("suit un compte renommé grâce à son identifiant", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["compte/forge"]);
    fakeApp({
      installations: { 7: { ...mine, account: { id: 1, login: "nouveau" } } },
      repositories: { 7: [owned(1, "nouveau/forge", 1)] },
    });
    expect((await refresh(who)).status).toBe(200);
    expect(await read(who)).toMatchObject({ account: { login: "nouveau" }, repositories: [{ name: "nouveau/forge" }] });
  });

  it("repasse par GitHub quand il ne peut pas être sûr, sans toucher à la liste", async () => {
    const [who, unknown] = [await signIn(), await signIn()];
    await giveRepositories(who.id, ["guilde/forge"]);
    await know(who, 8);
    expect(await errorOf(await refresh(unknown))).toBe("github_reconnect");

    const many = Array.from({ length: 60 }, (_, i) => owned(i + 1, `guilde/depot-${i}`, 99));
    const requests = fakeApp({ installations: { 8: guild }, repositories: { 8: many } });
    const refused = await refresh(who);
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("github_reconnect");
    expect(requests.length).toBeLessThan(50);
    expect(requests.at(-1)?.method).toBe("DELETE");

    vi.restoreAllMocks();
    fakeApp({ installations: { 8: { ...guild, suspended_at: "2026-01-01T00:00:00Z" } }, repositories: {} });
    expect(await errorOf(await refresh(who))).toBe("github_reconnect");
    expect(await names(who)).toEqual(["guilde/forge"]);
  });

  it("garde la liste si GitHub est en panne", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["compte/forge"]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fakeApp({ installations: {}, repositories: {}, status: 500 });
    const failed = await refresh(who);
    expect(failed.status).toBe(502);
    expect(log.mock.calls).toEqual([["github_refresh_failed", "github_refresh_500"]]);
    expect(await names(who)).toEqual(["compte/forge"]);
  });

  it("ne remet pas une liste retirée pendant la lecture", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["compte/forge"]);
    fakeApp({
      installations: { 7: mine },
      own: 7,
      repositories: { 7: [owned(1, "compte/forge", 1)] },
      during: () => env.DB.prepare("DELETE FROM github_accounts WHERE member_id = ?").bind(who.id).run(),
    });
    expect(await errorOf(await refresh(who))).toBe("conflict");
    expect(await read(who)).toMatchObject({ account: null, repositories: [] });
    const audit = "SELECT count(*) AS n FROM audit_log WHERE actor_id = ? AND action = 'github.refresh'";
    expect(await env.DB.prepare(audit).bind(who.id).first()).toEqual({ n: 0 });
  });
});

describe("dépôt d'un projet", () => {
  const create = (who: Person, repository: string | null) =>
    call("/api/projects", {
      method: "POST",
      headers: who.headers,
      body: JSON.stringify({ name: "Forge", services: [{ name: "site", kind: "site" }], repository }),
    });
  const idOf = async (response: Response) => ((await response.json()) as { project: { id: string } }).project.id;
  const change = (who: Person, id: string, repository: string | null) =>
    call(`/api/projects/${id}`, { method: "PATCH", headers: who.headers, body: JSON.stringify({ repository }) });
  const link = (id: string) =>
    env.DB.prepare("SELECT repository, repository_id, installation_id FROM projects WHERE id = ?").bind(id).first();

  it("n'accepte qu'un dépôt de sa propre liste, à jour", async () => {
    const [who, other] = [await signIn(), await signIn("fullonce")];
    await giveRepositories(who.id, ["leo/forge"]);
    const refused = await create(other, "leo/forge");
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toBe("repository_unavailable");

    const id = await idOf(await create(who, "Leo/Forge"));
    expect(await link(id)).toEqual({ repository: "leo/forge", repository_id: 1, installation_id: 7 });
    expect((await change(who, id, "leo/autre")).status).toBe(403);
    expect((await change(other, id, "leo/forge")).status).toBe(403);

    await giveRepositories(who.id, ["leo/forge"], Date.now() - LIST_SECONDS * 1000 - 1000);
    expect(await read(who)).toMatchObject({ account: { expired: true }, repositories: [] });
    expect((await create(who, "leo/forge")).status).toBe(403);
  });

  it("se retire sans GitHub, et reste en place si le compte est retiré", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["leo/forge"]);
    const id = await idOf(await create(who, "leo/forge"));
    expect((await call("/api/github", { method: "DELETE", headers: who.headers })).status).toBe(200);
    expect(await read(who)).toMatchObject({ account: null, repositories: [] });
    const left = "SELECT count(*) AS n FROM github_repositories WHERE member_id = ?";
    expect(await env.DB.prepare(left).bind(who.id).first()).toEqual({ n: 0 });
    expect(await link(id)).toMatchObject({ repository: "leo/forge" });
    expect((await change(who, id, null)).status).toBe(200);
    expect(await link(id)).toEqual({ repository: null, repository_id: null, installation_id: null });
  });
});
