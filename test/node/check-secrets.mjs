// Lancé par `node --test` : vérifie que le détecteur de secrets attrape bien ce qu'il doit attraper.
// Les faux secrets sont assemblés à l'exécution pour ne pas figurer tels quels dans le dépôt.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scan } from "../../scripts/check-secrets.mjs";

const filler = (length) => "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0u1V2w3X4y5Z6a7B8c9D0e1F2g3H4".slice(0, length);

const LEAKS = {
  "clé privée": `-----BEGIN ${"RSA"} PRIVATE KEY-----`,
  "jeton GitHub": `ghp_${filler(36)}`,
  "jeton de bot Discord": `M${filler(23)}.${filler(6)}.${filler(27)}`,
  "webhook Discord": `https://discord.com/api/webhooks/123456789012345678/${filler(40)}`,
  "jeton Cloudflare": `cfut_${filler(40)}`,
  "clé AWS": `AKIA${"ABCDEFGHIJKLMNOP"}`,
  "secret écrit en dur": `DISCORD_CLIENT_SECRET = "${filler(32)}"`,
};

for (const [label, leak] of Object.entries(LEAKS)) {
  test(`détecte : ${label}`, () => {
    const findings = scan("src/exemple.ts", `const a = 1;\n${leak}\n`);
    assert.ok(
      findings.some((finding) => finding.includes(label)),
      `non détecté : ${label}`,
    );
    assert.ok(
      findings.every((finding) => !finding.includes(leak)),
      "le secret ne doit pas être affiché",
    );
  });
}

for (const path of [".env", ".env.production", "config/.dev.vars", "cle.pem", "deploy.key"]) {
  test(`refuse le fichier ${path}`, () => {
    assert.equal(scan(path, "").length, 1);
  });
}

test("laisse passer le code normal et les fichiers d'exemple", () => {
  assert.deepEqual(scan(".env.example", "DISCORD_CLIENT_SECRET=\n"), []);
  assert.deepEqual(
    scan("src/a.ts", 'const token = env.CLOUDFLARE_API_TOKEN;\nconst id = "00000000-0000-4000-8000-000000000000";'),
    [],
  );
});
