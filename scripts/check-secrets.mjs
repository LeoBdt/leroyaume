// Refuse tout fichier suivi par git qui ressemble à un secret. Le dépôt est public : ce contrôle tourne
// dans `pnpm check` et dans l'intégration continue. Il ne remplace pas la détection de secrets de GitHub,
// il la double. Avec `--push`, il lit les commits sur le point de partir et bloque l'envoi : un secret poussé
// est public, même s'il est retiré au commit suivant.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Fichiers qui ne doivent jamais être suivis, quel que soit leur contenu.
const FORBIDDEN_FILES = [
  /(^|\/)\.env(\.(?!example$)[^/]*)?$/,
  /(^|\/)\.dev\.vars(?!\.example$)/,
  /\.(pem|key|p12|pfx)$/,
];

const PATTERNS = [
  ["clé privée", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["jeton GitHub", /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["jeton de bot Discord", /\b[MNO][A-Za-z0-9_-]{23,25}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}\b/],
  ["webhook Discord", /discord(app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/],
  ["jeton Cloudflare", /\bcf(k|ut|at)_[A-Za-z0-9_-]{30,}\b/],
  ["jeton Railway ou Vercel en clair", /\b(RAILWAY|VERCEL)_(API_)?TOKEN\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}/],
  ["clé AWS", /\bAKIA[0-9A-Z]{16}\b/],
  [
    "secret écrit en dur",
    /\b[A-Z0-9_]*(SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/,
  ],
];

// Ces fichiers contiennent volontairement des motifs ou de faux secrets.
const SKIPPED = new Set(["pnpm-lock.yaml", "scripts/check-secrets.mjs", "test/node/check-secrets.mjs"]);

export function scan(path, content) {
  const findings = [];
  if (FORBIDDEN_FILES.some((pattern) => pattern.test(path))) findings.push(`${path} : fichier interdit dans le dépôt`);
  content.split("\n").forEach((line, index) => {
    for (const [label, pattern] of PATTERNS) {
      // Le secret lui-même n'est jamais affiché, seulement son emplacement.
      if (pattern.test(line)) findings.push(`${path}:${index + 1} : ${label}`);
    }
  });
  return findings;
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 });

/** Les vraies valeurs des fichiers `.env` de cette machine, y compris ceux des autres dossiers de travail. */
export function localSecrets() {
  const folders = git("worktree", "list", "--porcelain", "-z")
    .split("\0")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  const secrets = new Map();
  for (const folder of folders) {
    let content = "";
    try {
      content = readFileSync(join(folder, ".env"), "utf8");
    } catch {
      continue; // pas de fichier .env ici
    }
    for (const line of content.split("\n")) {
      const [, name, raw] = line.match(/^\s*(?:export\s+)?(\w+)\s*=\s*(.*?)\s*$/) ?? [];
      if (!name) continue;
      // Une valeur courte se retrouverait partout par hasard. Une longue est aussi reconnue par morceaux.
      for (const value of raw.replace(/^(["'])(.*)\1$/, "$2").split(",")) {
        const parts = value.length > 80 ? value.match(/.{40}/g) : [value.trim()];
        for (const part of parts) if (part.length >= 12) secrets.set(part, name);
      }
    }
  }
  return secrets;
}

const findValues = (place, content, secrets) => [
  ...new Set(
    [...secrets].filter(([value]) => content.includes(value)).map(([, name]) => `${place} : valeur de ${name}`),
  ),
];

/** Contrôle chaque commit envoyé, message compris. `refs` est ce que git donne à un crochet `pre-push`. */
export function scanPush(refs, secrets = localSecrets()) {
  const tips = refs
    .split("\n")
    .map((line) => line.split(" ")[1])
    .filter((sha) => sha && !/^0+$/.test(sha)); // que des zéros : une branche supprimée
  if (tips.length === 0) return [];
  const findings = [];
  for (const commit of git("rev-list", ...tips, "--not", "--remotes")
    .split("\n")
    .filter(Boolean)) {
    const short = commit.slice(0, 7);
    const message = git("show", "-s", "--format=%an%n%ae%n%B", commit);
    findings.push(...scan(`${short} message`, message), ...findValues(`${short} message`, message, secrets));
    const paths = git(
      "diff-tree",
      "-r",
      "-m",
      "--root",
      "--no-commit-id",
      "--name-only",
      "--diff-filter=d",
      "-z",
      commit,
    );
    for (const path of new Set(paths.split("\0").filter(Boolean))) {
      const content = git("cat-file", "blob", `${commit}:${path}`);
      if (!SKIPPED.has(path)) findings.push(...scan(path, content).map((finding) => `${short} ${finding}`));
      findings.push(...findValues(`${short} ${path}`, content, secrets));
    }
  }
  return findings;
}

function scanFiles() {
  // Fichiers suivis et fichiers nouveaux non ignorés : ce qui partirait au prochain commit.
  const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    .split("\0")
    .filter((file) => file && !SKIPPED.has(file));
  const findings = files.flatMap((file) => {
    try {
      return scan(file, readFileSync(file, "utf8"));
    } catch {
      return []; // fichier supprimé mais encore dans l'index
    }
  });
  return { findings, summary: `Aucun secret détecté dans ${files.length} fichiers.` };
}

if (import.meta.main) {
  const pushing = process.argv.includes("--push");
  const { findings, summary } = pushing
    ? { findings: scanPush(readFileSync(0, "utf8")), summary: "Aucun secret dans les commits envoyés." }
    : scanFiles();
  if (findings.length > 0) {
    const list = findings.map((finding) => `  ${finding}`).join("\n");
    console.error(`${pushing ? "Envoi bloqué. " : ""}Secrets possibles dans le dépôt :\n${list}`);
    if (pushing) {
      console.error(
        "Rien n'est parti. Corrige le commit lui-même : un commit de plus laisserait le secret dans l'historique.",
      );
    }
    process.exit(1);
  }
  console.log(summary);
}
