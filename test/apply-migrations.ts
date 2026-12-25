import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Chaque fichier de test démarre sur une base vide où toutes les migrations sont appliquées.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
