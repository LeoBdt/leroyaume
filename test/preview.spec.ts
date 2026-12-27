import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import card from "../public/card.png?inline";
import cardPreprod from "../public/card-preprod.png?inline";
import icon from "../public/icon.png?inline";
import iconPreprod from "../public/icon-preprod.png?inline";
import worker from "../src/worker";

const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(",")[1] ?? ""), (char) => char.charCodeAt(0));
const IMAGES = new Map([
  ["/card.png", bytesOf(card)],
  ["/card-preprod.png", bytesOf(cardPreprod)],
  ["/icon.png", bytesOf(icon)],
  ["/icon-preprod.png", bytesOf(iconPreprod)],
]);

/** Les fichiers du site, servis comme en ligne : une adresse inconnue reçoit la page d'accueil. */
const ASSETS = {
  fetch: async (request: Request) => {
    const image = IMAGES.get(new URL(request.url).pathname);
    return new Response(image ?? html, { headers: { "Content-Type": image ? "image/png" : "text/html" } });
  },
} as unknown as Env["ASSETS"];

const SITES = [
  { environment: "production", origin: "https://leroyaume.fun", image: "/card.png", mark: "", color: "#4a90e2" },
  {
    environment: "preprod",
    origin: "https://preprod.leroyaume.fun",
    image: "/card-preprod.png",
    mark: "-preprod",
    color: "#bf3529",
  },
];

for (const { environment, origin, image, mark, color } of SITES) {
  // Comme un robot d'aperçu : aucun cookie.
  const visit = (path: string) =>
    worker.fetch(
      new Request(origin + path, { headers: { "User-Agent": "Discordbot/2.0" } }) as Parameters<typeof worker.fetch>[0],
      { ...env, ENVIRONMENT: environment, ASSETS } as unknown as Env,
      { waitUntil() {} } as unknown as ExecutionContext,
    );
  const read = async (path: string) => {
    const text = await (await visit(path)).text();
    const tags = [...text.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)];
    return { text, title: text.match(/<title>(.*)<\/title>/)?.[1], tags: new Map(tags.map(([, k, v]) => [k, v])) };
  };

  describe(`aperçu de lien, ${environment}`, () => {
    it("a toutes ses balises, avec les adresses de cet environnement", async () => {
      const { title, tags, text } = await read("/");
      expect(title).toBe("Le Royaume");
      expect(Object.fromEntries(tags)).toMatchObject({
        "theme-color": color,
        "og:type": "website",
        "og:locale": "fr_FR",
        "og:site_name": new URL(origin).host,
        "og:url": `${origin}/`,
        "og:title": title,
        "og:description": tags.get("description"),
        "og:image": origin + image,
        "og:image:type": "image/png",
        "og:image:width": "1200",
        "og:image:height": "630",
        "og:image:alt": expect.stringMatching(/./),
        "twitter:card": "summary_large_image",
      });
      expect(tags.get("description")).toMatch(/./);
      for (const [address] of text.matchAll(/https:\/\/[^"/]+/g)) expect(address).toBe(origin);
    });

    it("décrit la page de confidentialité", async () => {
      const { title, tags } = await read("/confidentialite");
      expect(title).toBe("Confidentialité · Le Royaume");
      expect(tags.get("og:title")).toBe(title);
      expect(tags.get("og:url")).toBe(`${origin}/confidentialite`);
      expect(tags.get("og:description")).toBe(tags.get("description"));
      expect(tags.get("description")).not.toBe((await read("/")).tags.get("description"));
      expect(tags.get("og:image")).toBe(origin + image);
    });

    it("ne dit rien d'un projet ni d'une page réservée", async () => {
      const home = (await read("/")).text;
      for (const path of ["/projets/0123456789abcdef", "/projets/inconnu?onglet=equipe", "/membres", "/nimporte"]) {
        expect((await read(path)).text).toBe(home);
      }
    });

    it("montre une image PNG légère de 1200 sur 630, lisible sans connexion", async () => {
      const response = await visit(new URL((await read("/")).tags.get("og:image") ?? "").pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      const data = await response.arrayBuffer();
      const view = new DataView(data);
      expect(view.getUint32(0)).toBe(0x89504e47);
      expect([view.getUint32(16), view.getUint32(20)]).toEqual([1200, 630]);
      expect(data.byteLength).toBeLessThan(100_000);
    });

    it("a son icône d'onglet sans connexion, même demandée à l'adresse classique", async () => {
      const links = [...(await read("/")).text.matchAll(/<link rel="[^"]+"[^>]* href="([^"]+)"/g)].map(
        ([, href]) => href,
      );
      expect(links).toEqual(
        ["png", "svg", "png"].map((type) => `/icon${mark}.${type}`).concat(`/manifest${mark}.webmanifest`),
      );
      const response = await visit("/favicon.ico");
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(IMAGES.get(`/icon${mark}.png`));
    });

    it("reste hors des moteurs de recherche, avec ses protections", async () => {
      for (const path of ["/", "/confidentialite", "/projets/0123456789abcdef", image]) {
        const { headers } = await visit(path);
        expect(headers.get("X-Robots-Tag")).toBe("noindex");
        expect(headers.get("Content-Security-Policy")).toMatch(/^default-src '(self|none)'/);
      }
    });
  });
}
