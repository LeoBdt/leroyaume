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
    for (const method of ["POST", "DELETE"]) {
      const path = method === "POST" ? "/api/github/connect" : "/api/github";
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
