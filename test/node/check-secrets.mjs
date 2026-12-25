// Lancé par `node --test` : vérifie que le détecteur de secrets attrape bien ce qu'il doit attraper.
// Les faux secrets sont assemblés à l'exécution pour ne pas figurer tels quels dans le dépôt.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** Un dépôt jetable avec le vrai verrou, et un « GitHub » local où pousser. */
function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), "verrou-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = join(root, "travail");
  // Lancé pendant un vrai `git push`, ce test hériterait sinon du dépôt en cours.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const options = { cwd: work, env, encoding: "utf8" };
  const git = (...args) => execFileSync("git", args, { ...options, stdio: "pipe" });
  mkdirSync(work);
  execFileSync("git", ["init", "-q", "--bare", join(root, "distant")], { env });
  git("init", "-q", "-b", "main");
  for (const [key, value] of Object.entries({
    "user.name": "Essai",
    "user.email": "essai@example.com",
    "commit.gpgsign": "false",
    "core.hooksPath": ".githooks",
  })) {
    git("config", key, value);
  }
  git("remote", "add", "origin", join(root, "distant"));
  for (const path of [".githooks", "scripts/check-secrets.mjs"]) {
    cpSync(new URL(`../../${path}`, import.meta.url), join(work, path), { recursive: true });
  }
  writeFileSync(join(work, ".gitignore"), ".env\n");
  const commit = (files, message = "essai") => {
    for (const [path, content] of Object.entries(files)) writeFileSync(join(work, path), content);
    git("add", "-A");
    git("commit", "-q", "-m", message);
  };
  const push = (...args) => {
    const { status, stderr } = spawnSync("git", ["push", "-q", "origin", ...args], options);
    return { ok: status === 0, stderr };
  };
  commit({ "a.txt": "bonjour" });
  assert.deepEqual(push("main").ok, true);
  return { commit, push, env: (content) => writeFileSync(join(work, ".env"), content) };
}

test("le verrou bloque un secret, même retiré au commit suivant", (t) => {
  const { commit, push } = sandbox(t);
  const leak = `ghp_${filler(36)}`;
  commit({ "a.txt": leak });
  commit({ "a.txt": "rien" });
  const { ok, stderr } = push("main");
  assert.equal(ok, false);
  assert.match(stderr, /Envoi bloqué[\s\S]*a\.txt:1 : jeton GitHub/);
  assert.ok(!stderr.includes(leak), "le secret ne doit pas être affiché");
  assert.equal(push("main:autre").ok, false);
});

test("le verrou bloque une vraie valeur du fichier .env, même sans motif connu", (t) => {
  const { commit, push, env } = sandbox(t);
  const long = filler(68).repeat(3);
  env(`COURT=main\nIDS=111111111111111111, 222222222222222222\nCLE="${long}"\n`);
  commit({ "a.txt": "main" });
  assert.equal(push("main").ok, true);
  for (const [name, content] of Object.entries({ IDS: "x222222222222222222x", CLE: `début ${long.slice(30, 130)}` })) {
    commit({ "a.txt": content });
    const { ok, stderr } = push("main");
    assert.equal(ok, false, name);
    assert.match(stderr, new RegExp(`valeur de ${name}`));
    assert.ok(!stderr.includes(content), "la valeur ne doit pas être affichée");
  }
});

test("le verrou lit aussi les messages, et laisse passer le reste", (t) => {
  const { commit, push } = sandbox(t);
  commit({ "b.txt": "normal" });
  assert.equal(push("main").ok, true);
  assert.equal(push("main:autre").ok, true);
  assert.equal(push("--delete", "autre").ok, true);
  commit({ "b.txt": "encore" }, `essai cfut_${filler(40)}`);
  assert.match(push("main").stderr, /message:\d+ : jeton Cloudflare/);
});
