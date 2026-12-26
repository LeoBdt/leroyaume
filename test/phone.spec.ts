import { expect, it, vi } from "vitest";
import manifest from "../public/manifest.webmanifest?raw";
import manifestPreprod from "../public/manifest-preprod.webmanifest?raw";

vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { keyboardLift } = await import("../src/web/phone");

it("place les barres du bas au-dessus du clavier, et seulement du clavier", () => {
  const see = (height: number, offsetTop = 0, scale = 1) => keyboardLift(800, { height, offsetTop, scale });
  expect(see(460)).toBe(340);
  // Safari a fait glisser la page pour montrer le champ.
  expect(see(460, 200)).toBe(140);
  expect(see(460, 340)).toBe(0);
  // Barre d'adresse, zoom, clavier fermé.
  expect(see(720)).toBeNull();
  expect(see(400, 0, 2)).toBeNull();
  expect(see(800)).toBeNull();
});

it("s'ouvre en plein écran depuis l'écran d'accueil, avec l'icône de son environnement", () => {
  for (const [text, icon] of [
    [manifest, "/icon."],
    [manifestPreprod, "/icon-preprod."],
  ] as const) {
    const { display, start_url, icons } = JSON.parse(text) as Record<string, unknown> & { icons: { src: string }[] };
    expect({ display, start_url }).toEqual({ display: "standalone", start_url: "/projets" });
    for (const { src } of icons) expect(src).toContain(icon);
  }
});
