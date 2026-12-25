import { bindings, defineConfig } from "cf/config";
import DATABASES from "./databases.json" with { type: "json" };
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

// Bases D1 : identifiants renvoyés par `cf d1 create`, gardés dans databases.json. Ce ne sont pas des
// secrets. « local » est simulée sur ta machine pour le développement et les tests.

/**
 * Le mode choisit l'environnement : `--mode preprod` pour la préproduction, production sinon.
 * En développement et en test, tout est simulé en local et rien ne touche Cloudflare.
 */
export default defineConfig(({ mode }) => {
  const target = mode === "preprod" ? "preprod" : "production";
  const local = mode === "development" || mode === "test";

  return {
    worker: {
      name: target === "preprod" ? "royaume-preprod" : "royaume",
      compatibilityDate: "2026-12-01",
      entrypoint,
      // Pas d'adresse *.workers.dev ni d'aperçu public : le site n'est joignable que par son domaine.
      workersDev: false,
      domains: [target === "preprod" ? "preprod.leroyaume.fun" : "leroyaume.fun"],
      previewUrls: false,
      observability: { enabled: true },
      assets: {
        notFoundHandling: "single-page-application",
        // Le Worker traite toutes les requêtes, fichiers statiques compris : les en-têtes de sécurité
        // sont posés à un seul endroit (src/http/security.ts).
        runWorkerFirst: true,
      },
      env: {
        ENVIRONMENT: bindings.text(local ? mode : target),
        DB: bindings.d1(DATABASES[local ? "local" : target]),
        ASSETS: bindings.assets(),
        // Identifie la version qui répond : la mise en ligne vérifie que c'est la bonne.
        VERSION: bindings.versionMetadata(),
      },
    },
  };
});
