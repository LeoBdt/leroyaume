import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { avatarPath, avatarVersion } from "../src/core/avatars";
import { iconsIn, iconType } from "../src/core/icons";
import type { Member } from "../src/core/members";
import { ICON_SIZE } from "../src/core/project-rules";
import type { Project } from "../src/core/projects";
import { call, errorOf, giveRepositories, ORIGIN, signIn } from "./helpers";

afterEach(() => vi.restoreAllMocks());

type Person = Awaited<ReturnType<typeof signIn>>;

const HASH = "0123456789abcdef0123456789abcdef";

/** Un début de PNG crédible : seul l'en-tête est vérifié, le navigateur a déjà redessiné l'image. */
function png(width = ICON_SIZE, height = width, length = 200): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const create = async (who: Person, more = {}) => {
  const body = JSON.stringify({ name: "Gazette", services: [{ name: "site", kind: "site" }], ...more });
  const response = await call("/api/projects", { method: "POST", headers: who.headers, body });
  return ((await response.json()) as { project: Project }).project;
};
const send = (who: Person, id: string, method: string, body?: BodyInit) =>
  call(`/api/projects/${id}/icon`, { method, headers: who.headers, ...(body && { body }) });
const iconOf = async (who: Person, id: string) =>
  ((await (await who.get(`/api/projects/${id}`)).json()) as { project: Project }).project.icon;

describe("icône d'un projet", () => {
  it("s'enregistre, change d'adresse à chaque image, et se retire", async () => {
    const owner = await signIn();
    const { id, icon } = await create(owner);
    expect(icon).toBeNull();
    expect((await owner.get(`/api/projects/${id}/icon`)).status).toBe(404);
    const image = png();
    image[100] = 7;
    expect((await send(owner, id, "PUT", image)).status).toBe(200);
    const first = await iconOf(owner, id);
    const response = await owner.get(`/api/projects/${id}/icon?v=${first}`);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(image);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toMatch(/^private/);
    await send(owner, id, "PUT", png());
    expect(await iconOf(owner, id)).not.toBe(first);
    expect((await send(owner, id, "DELETE")).status).toBe(200);
    expect(await iconOf(owner, id)).toBeNull();
  });

  it("n'accepte qu'un PNG à la bonne taille", async () => {
    const owner = await signIn();
    const { id } = await create(owner);
    const wrong = [
      new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>${" ".repeat(60)}`,
      ),
      new Uint8Array(),
      png().slice(0, 30),
      png(ICON_SIZE, ICON_SIZE + 1),
      png(30_000),
      png(ICON_SIZE, ICON_SIZE, 150_001),
    ];
    for (const image of wrong) expect((await send(owner, id, "PUT", image)).status).toBe(400);
    expect(await iconOf(owner, id)).toBeNull();
  });

  it("suit les droits sur la fiche, et reste cachée avec un projet privé", async () => {
    const [owner, other] = [await signIn(), await signIn()];
    const [open, hidden] = [await create(owner), await create(owner, { private: true })];
    for (const { id } of [open, hidden]) await send(owner, id, "PUT", png());
    expect((await other.get(`/api/projects/${open.id}/icon`)).status).toBe(200);
    expect((await send(other, open.id, "PUT", png())).status).toBe(403);
    expect((await send(other, open.id, "DELETE")).status).toBe(403);
    expect((await other.get(`/api/projects/${hidden.id}/icon`)).status).toBe(404);
    expect((await send(other, hidden.id, "PUT", png())).status).toBe(404);
  });

  it("refuse une modification sans connexion, sans jeton ou depuis un sous-domaine", async () => {
    const owner = await signIn();
    const { id } = await create(owner);
    const { Cookie, "X-CSRF-Token": token } = owner.headers;
    for (const method of ["PUT", "DELETE"]) {
      const attempt = (headers: Record<string, string>) =>
        call(`/api/projects/${id}/icon`, { method, headers, ...(method === "PUT" && { body: png() }) });
      expect((await attempt({ Origin: ORIGIN, "X-CSRF-Token": token })).status).toBe(401);
      expect(await errorOf(await attempt({ Origin: ORIGIN, Cookie }))).toBe("csrf_refused");
      const sibling = { Cookie, "X-CSRF-Token": token, Origin: "https://gazette.royaume.test" };
      expect(await errorOf(await attempt(sibling))).toBe("origin_refused");
    }
    expect(await iconOf(owner, id)).toBeNull();
  });
});

describe("icône d'un dépôt", () => {
  it("trouve les images nommées comme une icône, la plus parlante d'abord", () => {
    const sizes = new Map([
      ["apps/web/public/favicon-32.png", 185],
      ["apps/web/src/app/icon.svg", 349],
      ["docs/logo.svg", 831],
      ["assets/logo.svg", 1022],
      ["assets/logo-wordmark.svg", 547],
      ["tests/logo.png", 100],
      ["logo.png", 900_000],
      ["src/icon.tsx", 100],
    ]);
    expect(iconsIn(sizes)).toEqual(["assets/logo.svg", "docs/logo.svg", "apps/web/src/app/icon.svg"]);
    expect(
      iconsIn(
        new Map([
          ["public/icon-192x192.png", 5],
          ["public/icon.png", 9],
        ]),
      ),
    ).toEqual(["public/icon.png", "public/icon-192x192.png"]);
  });

  it("ne lit rien d'autre que ces images", () => {
    for (const path of [
      "",
      ".env",
      "logo.png/../../.env",
      "../logo.png",
      "a b/logo.png",
      "logo.png?x=1",
      "logo.html",
    ]) {
      expect(iconType(path), path).toBeNull();
    }
  });

  it("se lit avec un accès à ce seul dépôt, et un SVG n'a droit à rien", async () => {
    const [who, other] = [await signIn(), await signIn()];
    await giveRepositories(who.id, ["leo/forge"]);
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const { method, url } = new Request(input as RequestInfo, init as RequestInit);
      seen.push(`${method} ${new URL(url).pathname}`);
      if (method === "POST") return Response.json({ token: "acces-de-test" }, { status: 201 });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return new Response("<svg/>");
    });
    const path = "/api/github/repositories/1/icon?path=";
    expect((await other.get(`${path}logo.svg`)).status).toBe(403);
    expect((await who.get(`${path}.env`)).status).toBe(400);
    expect(seen).toEqual([]);
    const response = await who.get(`${path}assets/logo.svg`);
    expect(response.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(response.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(seen).toEqual([
      "POST /app/installations/7/access_tokens",
      "GET /repos/leo/forge/contents/assets/logo.svg",
      "DELETE /installation/token",
    ]);
  });
});

describe("photo d'un membre", () => {
  it("préfère celle du serveur, et refuse toute référence inattendue", () => {
    expect(avatarPath("1", "2", HASH, `a_${HASH}`)).toBe(`guilds/1/users/2/avatars/${HASH}`);
    expect(avatarPath("1", "2", null, `a_${HASH}`)).toBe(`avatars/2/a_${HASH}`);
    for (const wrong of [null, undefined, 3, "", "../../secret", `${HASH}/..`]) {
      expect(avatarPath("1", "2", wrong, wrong)).toBeNull();
    }
    expect(avatarVersion(`avatars/2/a_${HASH}`)).toBe("89abcdef");
  });

  it("passe par le site, pour les membres connectés seulement", async () => {
    const [who, plain] = [await signIn(), await signIn()];
    await env.DB.prepare("UPDATE members SET avatar = ? WHERE id = ?").bind(`avatars/${who.id}/${HASH}`, who.id).run();
    const { member } = (await (await who.get("/api/me")).json()) as { member: Member };
    expect(member.avatar).toBe("89abcdef");
    let type = "image/webp";
    const asked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("photo", { headers: { "Content-Type": type } }));
    const path = `/api/members/${who.id}/avatar`;
    expect((await call(path)).status).toBe(401);
    expect((await plain.get(`/api/members/${plain.id}/avatar`)).status).toBe(404);
    expect(asked).not.toHaveBeenCalled();
    const response = await plain.get(path);
    expect(await response.text()).toBe("photo");
    expect(asked.mock.calls[0]?.[0]).toBe(`https://cdn.discordapp.com/avatars/${who.id}/${HASH}.webp?size=128`);
    type = "text/html";
    expect((await plain.get(path)).status).toBe(404);
  });
});
