import { generateKeyPairSync, randomBytes } from "node:crypto";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    define: { "import.meta.env.VITE_COMMIT": JSON.stringify("abc1234") },
    plugins: [
      cloudflareTest({
        config: true,
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            DISCORD_CLIENT_SECRET: "secret-de-test",
            DISCORD_GUILD_ID: "900000000000000000",
            GITHUB_CLIENT_SECRET: "secret-github-de-test",
            // Une clé neuve à chaque lancement : aucune n'est écrite dans le dépôt.
            GITHUB_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 })
              .privateKey.export({ type: "pkcs8", format: "der" })
              .toString("base64"),
            GITHUB_WEBHOOK_SECRET: randomBytes(32).toString("hex"),
            RAILWAY_CLIENT_ID: "railway-de-test",
            RAILWAY_CLIENT_SECRET: "secret-railway-de-test",
            HOST_TOKENS_KEY: randomBytes(32).toString("base64"),
            FOUNDER_IDS: "100000000000000001,100000000000000002",
          },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts"] },
  };
});
