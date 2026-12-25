// Refuse tout fichier suivi par git qui ressemble à un secret. Le dépôt est public : ce contrôle tourne
// dans `pnpm check` et dans l'intégration continue. Il ne remplace pas la détection de secrets de GitHub,
// il la double.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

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

if (import.meta.main) {
  // Fichiers suivis et fichiers nouveaux non ignorés : ce qui partirait au prochain commit.
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file && !SKIPPED.has(file));
  const findings = files.flatMap((file) => {
    try {
      return scan(file, readFileSync(file, "utf8"));
    } catch {
      return []; // fichier supprimé mais encore dans l'index
    }
  });
  if (findings.length > 0) {
    console.error(`Secrets possibles dans le dépôt :\n${findings.map((finding) => `  ${finding}`).join("\n")}`);
    process.exit(1);
  }
  console.log(`Aucun secret détecté dans ${files.length} fichiers.`);
}
