import type { Kind } from "./project-rules";

/**
 * Devine le type d'un projet d'après son dépôt. Les fichiers viennent d'un membre : on y cherche des noms
 * connus, et seuls des textes écrits ici ressortent.
 */
export interface Detection {
  /** `null` si rien ne permet de trancher. */
  kind: Kind | null;
  stack: string[];
  buildCommand: string | null;
}

type Rule = [pattern: RegExp, name: string, kind: Kind];

/** Dans l'ordre : un bot qui a aussi un petit serveur web reste un bot. */
const NODE: Rule[] = [
  [/^(discord\.js|@discordjs\/core|eris|oceanic\.js|seyfert|@sapphire\/framework)$/, "discord.js", "bot"],
  [/^next$/, "Next.js", "site"],
  [/^nuxt$/, "Nuxt", "site"],
  [/^astro$/, "Astro", "site"],
  [/^@sveltejs\/kit$/, "SvelteKit", "site"],
  [/^(@remix-run\/|@react-router\/dev$)/, "React Router", "site"],
  [/^@angular\/core$/, "Angular", "site"],
  [/^(gatsby|@docusaurus\/core|vitepress|@11ty\/eleventy)$/, "Site statique", "site"],
  [/^@nestjs\/core$/, "NestJS", "api"],
  [/^fastify$/, "Fastify", "api"],
  [/^hono$/, "Hono", "api"],
  [/^elysia$/, "Elysia", "api"],
  [/^koa$/, "Koa", "api"],
  [/^express$/, "Express", "api"],
  [/^vite$/, "Vite", "site"],
];

/** Autres langages : le fichier qui liste les dépendances, et ce qu'on y reconnaît. */
const LANGUAGES: { file: string; name: string; rules: Rule[] }[] = [
  ...["requirements.txt", "pyproject.toml"].map((file) => ({
    file,
    name: "Python",
    rules: [
      [/\b(discord(\.py)?|py-cord|nextcord|disnake|hikari)\b/i, "discord.py", "bot"],
      [/\bfastapi\b/i, "FastAPI", "api"],
      [/\bflask\b/i, "Flask", "api"],
      [/\bdjango\b/i, "Django", "site"],
    ] as Rule[],
  })),
  {
    file: "go.mod",
    name: "Go",
    rules: [
      [/bwmarrin\/discordgo|disgoorg\/disgo/, "Discord", "bot"],
      [/gin-gonic\/gin|labstack\/echo|gofiber\/fiber|go-chi\/chi/, "serveur HTTP", "api"],
    ],
  },
  {
    file: "Cargo.toml",
    name: "Rust",
    rules: [
      [/^(serenity|poise|twilight-gateway)\b/m, "Discord", "bot"],
      [/^(axum|actix-web|rocket)\b/m, "serveur HTTP", "api"],
    ],
  },
  ...["pom.xml", "build.gradle", "build.gradle.kts"].map((file) => ({
    file,
    name: "Java",
    rules: [
      [/net\.dv8tion|discord4j|javacord/i, "Discord", "bot"],
      [/spring-boot-starter-web/, "Spring", "api"],
    ] as Rule[],
  })),
];

export const READ_FILES = ["package.json", ...LANGUAGES.map(({ file }) => file)];

function readPackage(content: string): { names: string[]; build: boolean } {
  try {
    const { dependencies, devDependencies, scripts } = JSON.parse(content) as Record<string, object | undefined>;
    return {
      names: [...Object.keys(dependencies ?? {}), ...Object.keys(devDependencies ?? {})],
      build: typeof (scripts as { build?: unknown } | undefined)?.build === "string",
    };
  } catch {
    return { names: [], build: false };
  }
}

function packageManager(files: ReadonlySet<string>): string {
  if (files.has("pnpm-lock.yaml")) return "pnpm";
  if (files.has("yarn.lock")) return "yarn";
  return files.has("bun.lock") || files.has("bun.lockb") ? "bun" : "npm";
}

/** `names` : les fichiers à la racine. `contents` : ceux de `READ_FILES` qui existent. */
export function detect(names: readonly string[], contents: Readonly<Record<string, string>>): Detection {
  const files = new Set(names);
  const docker = files.has("Dockerfile") ? ["Dockerfile détecté"] : [];
  const manifest = contents["package.json"];
  if (manifest !== undefined) {
    const { names: packages, build } = readPackage(manifest);
    const manager = packageManager(files);
    const buildCommand = build ? `${manager} run build` : null;
    const rule = NODE.find(([pattern]) => packages.some((name) => pattern.test(name)));
    if (rule) return { kind: rule[2], stack: [rule[1], ...docker], buildCommand };
    const kind = files.has("index.html") ? "site" : null;
    return { kind, stack: [manager === "bun" ? "Bun" : "Node.js", ...docker], buildCommand };
  }
  for (const { file, name, rules } of LANGUAGES) {
    const content = contents[file];
    if (content === undefined) continue;
    const rule = rules.find(([pattern]) => pattern.test(content));
    if (rule) return { kind: rule[2], stack: [name, rule[1], ...docker], buildCommand: null };
  }
  const language = LANGUAGES.find(({ file }) => files.has(file));
  if (language) return { kind: null, stack: [language.name, ...docker], buildCommand: null };
  if (files.has("index.html")) return { kind: "site", stack: ["Pages HTML", ...docker], buildCommand: null };
  return { kind: null, stack: docker, buildCommand: null };
}
