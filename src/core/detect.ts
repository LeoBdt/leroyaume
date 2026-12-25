import type { Kind } from "./project-rules";

/**
 * Devine le type d'un projet d'après son dépôt. Les fichiers viennent d'un membre : on y cherche des noms
 * connus, et seuls des textes écrits ici ressortent, avec le nom des dossiers une fois vérifié.
 */
export interface Detection {
  /** `null` si rien ne permet de trancher, ou si le dépôt contient des programmes de types différents. */
  kind: Kind | null;
  stack: string[];
  /** Vrai si c'est un serveur qui doit rester allumé, même pour un site. */
  alwaysOn: boolean;
  buildCommand: string | null;
  /** Les programmes trouvés dans des sous-dossiers, s'il y en a plusieurs. */
  programs: Program[];
}

export interface Program {
  folder: string;
  kind: Kind;
  stack: string[];
  alwaysOn: boolean;
}

export const DOCKER = "Docker détecté";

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

const MANIFESTS = new Set(["package.json", ...LANGUAGES.map(({ file }) => file)]);
const SKIPPED = /(^|\/)(node_modules|vendor|docs?|tests?|examples?|fixtures|templates?)\//i;
const MAX_MANIFESTS = 16;
/** Une interface servie par son propre serveur : c'est un site, mais il doit rester allumé. */
const INTERFACE = /^(react-dom|vue|svelte|preact|solid-js)$/;

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const fileOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Les fichiers à lire : à la racine, ou dans un dossier comme `apps/bot`. Les plus proches de la racine d'abord. */
export function manifestsIn(paths: readonly string[]): string[] {
  const depth = (path: string) => path.split("/").length;
  return paths
    .filter((path) => MANIFESTS.has(fileOf(path)) && depth(path) <= 3 && !SKIPPED.test(path))
    .filter((path) => /^[\w./-]{1,120}$/.test(path) && !path.includes(".."))
    .sort((a, b) => depth(a) - depth(b) || a.localeCompare(b))
    .slice(0, MAX_MANIFESTS);
}

const usesDocker = (paths: readonly string[]) =>
  paths.some(
    (path) =>
      path.split("/").length <= 3 &&
      !SKIPPED.test(path) &&
      /^((.+\.)?dockerfile(\..+)?|(docker-)?compose(\..+)?\.ya?ml)$/i.test(fileOf(path)),
  );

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

type Found = Omit<Program, "folder">;

/** Ce qu'un seul fichier de dépendances permet de reconnaître. */
function recognize(file: string, content: string, page: boolean): Found | null {
  if (file === "package.json") {
    const { names } = readPackage(content);
    const rule = NODE.find(([pattern]) => names.some((name) => pattern.test(name)));
    if (!rule) return null;
    const [, name, kind] = rule;
    if (kind === "api" && (page || names.some((other) => INTERFACE.test(other)))) {
      return { kind: "site", stack: [name, "interface web"], alwaysOn: true };
    }
    return { kind, stack: [name], alwaysOn: kind !== "site" };
  }
  for (const { name, rules } of LANGUAGES.filter((language) => language.file === file)) {
    const rule = rules.find(([pattern]) => pattern.test(content));
    // Hors de Node.js, même un site est un serveur.
    if (rule) return { kind: rule[2], stack: [name, rule[1]], alwaysOn: true };
  }
  return null;
}

/** `paths` : tous les fichiers du dépôt. `contents` : ceux de `manifestsIn`. */
export function detect(paths: readonly string[], contents: Readonly<Record<string, string>>): Detection {
  const root = new Set(paths.filter((path) => !path.includes("/")));
  const docker = usesDocker(paths) ? [DOCKER] : [];
  const all = new Set(paths);
  const byFolder = new Map<string, Found>();
  for (const path of manifestsIn(paths)) {
    const content = contents[path];
    const found =
      content === undefined ? null : recognize(fileOf(path), content, all.has(path.replace(/[^/]+$/, "index.html")));
    if (found && !byFolder.has(folderOf(path))) byFolder.set(folderOf(path), found);
  }
  const atRoot = byFolder.get("");
  byFolder.delete("");
  const programs = [...byFolder].map(([folder, found]) => ({ folder, ...found }));
  const build = contents["package.json"] !== undefined && readPackage(contents["package.json"]).build;
  const manager = packageManager(root);
  const buildCommand = build ? `${manager} run build` : null;

  if (programs.length > 1) {
    const [first] = programs;
    const same = programs.every(({ kind }) => kind === first?.kind);
    const alwaysOn = programs.some((program) => program.alwaysOn);
    return { kind: same && first ? first.kind : null, stack: docker, alwaysOn, buildCommand, programs };
  }
  const only = atRoot ?? programs[0];
  if (only) {
    return { kind: only.kind, stack: [...only.stack, ...docker], alwaysOn: only.alwaysOn, buildCommand, programs: [] };
  }
  const language = LANGUAGES.find(({ file }) => root.has(file))?.name;
  const page = root.has("index.html");
  const node = root.has("package.json") ? (manager === "bun" ? "Bun" : "Node.js") : null;
  const name = node ?? language ?? (page ? "Pages HTML" : null);
  const kind = page && !language ? "site" : null;
  return { kind, stack: [...(name ? [name] : []), ...docker], alwaysOn: false, buildCommand, programs: [] };
}
