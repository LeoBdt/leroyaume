import { execFileSync } from "node:child_process";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { version } from "./package.json" with { type: "json" };

const commit = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8" }).trim();

export default defineConfig({
  plugins: [react(), cloudflare()],
  define: {
    "import.meta.env.VITE_VERSION": JSON.stringify(version),
    "import.meta.env.VITE_COMMIT": JSON.stringify(commit),
  },
  // Rien d'intégré en `data:` : la politique de contenu n'autorise que des fichiers du site.
  build: { assetsInlineLimit: 0 },
});
