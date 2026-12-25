import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
  // Rien d'intégré en `data:` : la politique de contenu n'autorise que des fichiers du site.
  build: { assetsInlineLimit: 0 },
});
