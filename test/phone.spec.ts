import { expect, it } from "vitest";
import manifest from "../public/manifest.webmanifest?raw";
import manifestPreprod from "../public/manifest-preprod.webmanifest?raw";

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
