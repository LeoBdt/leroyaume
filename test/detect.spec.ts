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
    const program = { name: "site", folder: "", kind: "site", stack: ["Astro"], alwaysOn: false };
    expect(detect(["package.json", "pnpm-lock.yaml"], contents)).toEqual({
      kind: "site",
      stack: ["Astro"],
      programs: [{ ...program, build: "pnpm run build" }],
    });
    expect(detect(["package.json", "Dockerfile"], contents)).toMatchObject({
      stack: ["Astro", "Docker détecté"],
      programs: [{ ...program, build: "Dockerfile" }],
    });
    expect(detect(["package.json", "docker/base.Dockerfile"], node({ astro: "6" })).programs[0]?.build).toBeNull();
  });
});

describe("dépôt à plusieurs programmes", () => {
  const json = (dependencies: string[], more = {}) =>
    JSON.stringify({ dependencies: Object.fromEntries(dependencies.map((name) => [name, "1"])), ...more });
  /** Chaque programme trouvé, sous la forme « nom@dossier type construction ». */
  const found = (contents: Record<string, string>, others: string[] = []) =>
    detect([...Object.keys(contents), ...others], contents).programs.map(
      ({ name, folder, kind, build }) => `${name}@${folder || "."} ${kind}${build ? ` ${build}` : ""}`,
    );
  const BOT = json(["discord.js"]);

  it.each<[string, Record<string, string>, string[], string[]]>([
    [
      "rangés dans apps/, avec leurs Dockerfile",
      { "package.json": json([]), "apps/bot/package.json": BOT, "apps/web/package.json": json(["hono", "react-dom"]) },
      ["docker/bot.Dockerfile", "docker/postgres.Dockerfile", "examples/api/package.json"],
      ["bot@apps/bot bot docker/bot.Dockerfile", "web@apps/web site"],
    ],
    [
      "chacun dans son dossier, en plusieurs langages",
      { "backend/requirements.txt": "fastapi", "frontend/package.json": json(["vite"]) },
      ["backend/Dockerfile", "frontend/Dockerfile.playwright"],
      ["backend@backend api backend/Dockerfile", "frontend@frontend site"],
    ],
    [
      "un à la racine, les autres à côté",
      { "package.json": BOT, "api/package.json": json(["hono"]), "web/package.json": json(["next"]) },
      [],
      ["bot@. bot", "api@api api", "web@web site"],
    ],
    [
      "un bot Python et des pages",
      { "requirements.txt": "discord.py" },
      ["site/index.html"],
      ["bot@. bot", "site@site site"],
    ],
    [
      "dans le même package.json",
      { "package.json": json(["discord.js", "express"]) },
      ["src/bot/index.ts", "src/api.ts"],
      ["bot@. bot", "api@. api"],
    ],
    [
      "plus profonds",
      { "services/core/bot/package.json": BOT, "services/core/web/package.json": json(["next"]) },
      [],
      ["bot@services/core/bot bot", "web@services/core/web site"],
    ],
    [
      "décrits par un fichier compose",
      {
        "compose.yml": [
          "services:",
          "  db:",
          "    image: postgres",
          "  bot:",
          "    build: ./bot",
          "    environment:",
          "      context: ailleurs",
          "  site:",
          "    build:",
          "      context: .",
          "      dockerfile: docker/site.Dockerfile",
          "volumes:",
          "  api:",
          "    build: ./api",
        ].join("\n"),
      },
      ["bot/Dockerfile", "bot/main.py", "docker/site.Dockerfile"],
      ["bot@bot bot bot/Dockerfile", "site@. site docker/site.Dockerfile"],
    ],
  ])("les trouve : %s", (_label, contents, others, expected) => {
    expect(found(contents, others)).toEqual(expected);
  });

  it("ne propose ni les bibliothèques ni les outils partagés", () => {
    const contents = {
      "package.json": json([], { devDependencies: { vite: "8" }, workspaces: ["packages/*"] }),
      "packages/ui/package.json": json(["next"], { exports: "./index.js" }),
      "packages/web/package.json": json(["next"], { main: "index.js", scripts: { start: "next start" } }),
    };
    expect(found(contents)).toEqual(["web@packages/web site"]);
  });

  it("reconnaît un dépôt simple réglé par le fichier de pnpm", () => {
    expect(found({ "package.json": json([], { devDependencies: { vite: "8" } }) }, ["pnpm-workspace.yaml"])).toEqual([
      "site@. site",
    ]);
  });

  it("construit depuis la racine un Dockerfile qui prend du code partagé", () => {
    const app = { "apps/web/package.json": json(["next"]) };
    const shared = ["tsconfig.base.json", "packages/shared/index.ts", "apps/web/Dockerfile", "apps/web/src/page.tsx"];
    const built = (dockerfile: string, more = {}) =>
      found({ ...app, "apps/web/Dockerfile": dockerfile, ...more }, shared);
    const root = ["web@. site apps/web/Dockerfile"];
    const inside = ["web@apps/web site apps/web/Dockerfile"];
    expect(built("COPY package.json tsconfig.base.json ./")).toEqual(root);
    expect(built('COPY --chown=node:node ["packages/shared", "./shared"]')).toEqual(root);
    expect(built("COPY package.json \\\n  packages/shared/ ./")).toEqual(root);
    expect(built("COPY package.json package-lock.json* ./\nCOPY . .")).toEqual(inside);
    expect(built("COPY --from=builder /packages/shared ./shared\nCOPY src /packages/shared")).toEqual(inside);
    const compose = "services:\n  web:\n    build:\n      context: .\n      dockerfile: apps/web/Dockerfile";
    expect(built("COPY . .", { "compose.yml": compose })).toEqual(root);
    expect(manifestsIn(["Dockerfile", ...shared])).toEqual(["apps/web/Dockerfile"]);
  });

  it("supporte un fichier compose malformé ou piégé", () => {
    for (const text of ["", "services:", "services: []", "services:\nbot:\n  build: .", "\t\n: :\n"]) {
      expect(found({ "compose.yml": text })).toEqual([]);
    }
    const trapped = "services:\n  bot:\n    build: ../../secret\n  '<b>bot</b>':\n    build: .";
    expect(found({ "compose.yml": trapped }, ["Dockerfile"])).toEqual([]);
  });

  it("ignore les chemins douteux ou trop profonds, et limite les lectures", () => {
    const paths = ["a/b/c/d/e/package.json", "../package.json", "a b/package.json", "node_modules/x/package.json"];
    expect(manifestsIn(paths)).toEqual([]);
    const many = Array.from({ length: 50 }, (_, index) => `app-${index}/package.json`);
    expect(manifestsIn([...many, "compose.yml"])).toHaveLength(16);
    expect(manifestsIn([...many, "compose.yml"])).toContain("compose.yml");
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
    expect(await response.json()).toMatchObject({
      detection: { kind: "site", stack: ["Astro"], programs: [{ folder: "" }] },
    });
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
      detection: { kind: null, stack: [], programs: [] },
    });
  });
});
