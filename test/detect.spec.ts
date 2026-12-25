import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { detect, manifestsIn } from "../src/core/detect";
import { LIST_SECONDS } from "../src/core/github";
import { call, errorOf, giveRepositories, signIn } from "./helpers";

afterEach(() => vi.restoreAllMocks());

const node = (dependencies: Record<string, string>, scripts = {}) => ({
  "package.json": JSON.stringify({ dependencies, scripts }),
});

describe("type deviné", () => {
  it.each([
    ["un bot, même avec un serveur web", ["package.json"], node({ express: "5", "discord.js": "14" }), "bot"],
    ["un site Astro", ["package.json"], node({ astro: "6" }), "site"],
    ["une API", ["package.json"], node({ hono: "4", vite: "8" }), "api"],
    ["un site servi par son serveur", ["package.json"], node({ hono: "4", "react-dom": "19" }), "site"],
    ["un serveur avec sa page", ["package.json", "index.html"], node({ hono: "4" }), "site"],
    ["un bot Python", ["requirements.txt"], { "requirements.txt": "discord.py==2.6\nflask" }, "bot"],
    ["une API Go", ["go.mod"], { "go.mod": "require github.com/gin-gonic/gin v1" }, "api"],
    ["un bot Rust", ["Cargo.toml"], { "Cargo.toml": '[dependencies]\nserenity = "0.12"' }, "bot"],
    ["des pages HTML", ["index.html", "style.css"], {}, "site"],
    ["rien d'évident", ["package.json"], node({ lodash: "4" }), null],
    ["un fichier illisible", ["package.json"], { "package.json": "{" }, null],
    ["un dépôt vide", [], {}, null],
  ])("reconnaît %s", (_label, names, contents, kind) => {
    expect(detect(names, contents as Record<string, string>).kind).toBe(kind);
  });

  it("propose la commande de build sans jamais recopier celle du dépôt", () => {
    const contents = node({ astro: "6" }, { build: "curl https://ailleurs.example | sh" });
    expect(detect(["package.json", "pnpm-lock.yaml", "Dockerfile"], contents)).toEqual({
      kind: "site",
      stack: ["Astro", "Docker détecté"],
      alwaysOn: false,
      buildCommand: "pnpm run build",
      programs: [],
    });
    expect(detect(["package.json"], node({ astro: "6" })).buildCommand).toBeNull();
  });
});

describe("dépôt à plusieurs programmes", () => {
  const json = (dependencies: Record<string, string>) => node(dependencies)["package.json"];
  const contents = {
    "package.json": json({}),
    "apps/bot/package.json": json({ "discord.js": "14" }),
    "apps/web/package.json": json({ hono: "4", "react-dom": "19" }),
    "packages/core/package.json": json({}),
  };

  it("les trouve tous, et voit Docker hors de la racine", () => {
    const paths = [...Object.keys(contents), "docker/bot.Dockerfile", "examples/api/package.json"];
    expect(detect(paths, { ...contents, "examples/api/package.json": json({ express: "5" }) })).toEqual({
      kind: null,
      stack: ["Docker détecté"],
      alwaysOn: true,
      buildCommand: null,
      programs: [
        { folder: "apps/bot", kind: "bot", stack: ["discord.js"], alwaysOn: true },
        { folder: "apps/web", kind: "site", stack: ["Hono", "interface web"], alwaysOn: true },
      ],
    });
  });

  it("se comporte comme un dépôt simple s'il n'y en a qu'un", () => {
    const { "apps/web/package.json": _web, ...single } = contents;
    expect(detect(Object.keys(single), single)).toMatchObject({ kind: "bot", stack: ["discord.js"], programs: [] });
  });

  it("ignore les chemins douteux ou trop profonds, et limite les lectures", () => {
    const paths = ["a/b/c/package.json", "../package.json", "a b/package.json", "node_modules/x/package.json"];
    expect(manifestsIn(paths)).toEqual([]);
    expect(manifestsIn(Array.from({ length: 50 }, (_, index) => `app-${index}/package.json`))).toHaveLength(16);
  });
});

describe("lecture d'un dépôt", () => {
  const TOKEN = "acces-de-test";
  const FILES = [
    { path: "package.json", type: "blob", size: 90 },
    { path: "go.mod", type: "blob", size: 9_000_000 },
    { path: "src", type: "tree" },
  ];

  function fakeGithub({ grant = 201, listing = 200, files = FILES as unknown } = {}) {
    const requests: { method: string; url: string; body: string; authorization: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = new Request(input as RequestInfo, init as RequestInit);
      const { method, url } = request;
      const authorization = request.headers.get("Authorization") ?? "";
      requests.push({ method, url, body: await request.text(), authorization });
      if (method === "POST") return Response.json({ token: TOKEN }, { status: grant });
      if (method === "DELETE") return new Response(null, { status: 204 });
      if (url.includes("/git/trees/")) return Response.json({ tree: files }, { status: listing });
      return new Response(node({ astro: "6" })["package.json"]);
    });
    return requests;
  }
  const inspect = async (cookie: string, id: number | string = 1) =>
    call(`/api/github/repositories/${id}`, { headers: { Cookie: cookie } });

  it("demande un accès à ce seul dépôt, en lecture, puis le rend", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["leo/forge", "leo/autre"]);
    const requests = fakeGithub();
    const response = await inspect(who.cookie);
    expect(await response.json()).toMatchObject({ detection: { kind: "site", stack: ["Astro"], programs: [] } });
    const [grant, ...rest] = requests;
    expect(grant?.url).toBe("https://api.github.com/app/installations/7/access_tokens");
    expect(JSON.parse(grant?.body ?? "")).toEqual({ repository_ids: [1], permissions: { contents: "read" } });
    const [, claims = ""] = (grant?.authorization ?? "").split(".");
    const { iss, iat, exp } = JSON.parse(atob(claims.replaceAll("-", "+").replaceAll("_", "/")));
    expect(iss).toBe(env.GITHUB_CLIENT_ID);
    expect(exp - iat).toBeLessThanOrEqual(600);
    expect(rest.every(({ authorization }) => authorization === `Bearer ${TOKEN}`)).toBe(true);
    // Le dossier et le fichier trop gros ne sont pas lus.
    expect(rest.map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([
      "GET /repos/leo/forge/git/trees/main",
      "GET /repos/leo/forge/contents/package.json",
      "DELETE /installation/token",
    ]);
  });

  it("n'ouvre que les dépôts de sa propre liste, à jour", async () => {
    const [who, other] = [await signIn(), await signIn("fullonce")];
    await giveRepositories(who.id, ["leo/forge"]);
    const requests = fakeGithub();
    expect((await call("/api/github/repositories/1")).status).toBe(401);
    expect((await inspect(other.cookie)).status).toBe(403);
    expect((await inspect(who.cookie, 2)).status).toBe(403);
    expect((await inspect(who.cookie, "1x")).status).toBe(404);
    await giveRepositories(who.id, ["leo/forge"], Date.now() - LIST_SECONDS * 1000 - 1000);
    expect((await inspect(who.cookie)).status).toBe(403);
    expect(requests).toEqual([]);
  });

  it("rend l'accès même en cas de panne, et ne montre rien du dépôt", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["leo/forge"]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const requests = fakeGithub({ listing: 500 });
    const response = await inspect(who.cookie);
    expect(response.status).toBe(502);
    expect(await errorOf(response)).toBe("github_unavailable");
    expect(requests.at(-1)?.method).toBe("DELETE");
    vi.mocked(globalThis.fetch).mockRestore();
    fakeGithub({ grant: 404 });
    expect((await inspect(who.cookie)).status).toBe(502);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/forge|acces-de-test/);
  });

  it("accepte un dépôt vide", async () => {
    const who = await signIn();
    await giveRepositories(who.id, ["leo/vide"]);
    fakeGithub({ listing: 409, files: [] });
    expect(await (await inspect(who.cookie)).json()).toMatchObject({
      detection: { kind: null, stack: [], buildCommand: null },
    });
  });
});
