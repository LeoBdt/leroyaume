import { bindings, defineConfig, triggers } from "cf/config";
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
      // Suit les déploiements en cours, même quand personne ne regarde.
      triggers: [triggers.scheduled({ schedule: "* * * * *" })],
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
        // Freins contre l'acharnement : connexions par adresse IP, modifications par membre.
        LOGIN_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 30, period: 60 } }),
        CHANGE_LIMIT: bindings.rateLimit({ namespace: "1002", simple: { limit: 20, period: 60 } }),
        DISCORD_CLIENT_ID: bindings.text("1586039808025694380"),
        // Application GitHub : de quoi lire la liste des dépôts d'un membre.
        GITHUB_CLIENT_ID: bindings.text("Iv23liatAO2QS2q0QuYD"),
        GITHUB_INSTALL_URL: bindings.text("https://github.com/apps/leroyaume-fun/installations/new"),
        // Valeurs gardées dans le coffre de Cloudflare, et dans `.env` sur ta machine.
        DISCORD_CLIENT_SECRET: bindings.secret(),
        DISCORD_GUILD_ID: bindings.secret(),
        GITHUB_CLIENT_SECRET: bindings.secret(),
        GITHUB_PRIVATE_KEY: bindings.secret(), // format PKCS#8, en base64
        GITHUB_WEBHOOK_SECRET: bindings.secret(), // signe les annonces de push envoyées par GitHub
        // Application du site chez Railway. Sans identifiant, relier un compte Railway reste indisponible.
        RAILWAY_CLIENT_ID: bindings.text("rlwy_oaci_c0hDLnC5n7VDlLnldlSHcsGa"),
        RAILWAY_CLIENT_SECRET: bindings.secret(),
        HOST_TOKENS_KEY: bindings.secret(), // chiffre les accès aux comptes d'hébergeur : 32 octets en base64
        FOUNDER_IDS: bindings.secret(), // identifiants Discord séparés par des virgules
      },
    },
  };
});
