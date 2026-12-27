import type { Kind } from "./project-rules";

/**
 * Devine le type d'un projet d'après son dépôt. Les fichiers viennent d'un membre : on y cherche des noms
 * connus, et seuls des textes écrits ici ressortent, avec le nom des dossiers une fois vérifié.
 */
export interface Detection {
  /** `null` si rien ne permet de trancher, ou si le dépôt contient des programmes de types différents. */
  kind: Kind | null;
  stack: string[];
  /** Ce qui peut être mis en ligne séparément. Vide si rien n'est reconnu. */
  programs: Program[];
}

export interface Program {
  name: string;
  /** Vide : la racine du dépôt. C'est là que part la construction, même si le code du programme est plus loin. */
  folder: string;
  kind: Kind;
  stack: string[];
  /** Vrai si c'est un serveur qui doit rester allumé, même pour un site. */
  alwaysOn: boolean;
  /** Commande de build, ou chemin d'un Dockerfile. */
  build: string | null;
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
  {
    file: "composer.json",
    name: "PHP",
    rules: [
      [/"team-reflex\/discord-php"/, "Discord", "bot"],
      [/"(laravel\/framework|symfony\/framework-bundle|slim\/slim)"/, "serveur web", "site"],
    ],
  },
];

const MANIFESTS = new Set(["package.json", ...LANGUAGES.map(({ file }) => file)]);
const COMPOSE = /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/i;
const DOCKERFILE = /^((.+\.)?dockerfile|dockerfile\..+)$/i;
const SKIPPED = /(^|\/)(node_modules|vendor|docs?|tests?|examples?|fixtures|templates?)\//i;
const SAFE_PATH = /^[\w./-]{1,100}$/;
const MAX_DEPTH = 5;
const MAX_FILES = 16;
const MAX_DOCKERFILES = 5;
/** Une interface servie par son propre serveur : c'est un site, mais il doit rester allumé. */
const INTERFACE = /^(react-dom|vue|svelte|preact|solid-js)$/;
/** Dossiers dont le nom dit ce qu'ils contiennent, quand aucun fichier ne le dit. */
const NAMED: [pattern: RegExp, kind: Kind][] = [
  [/bot/i, "bot"],
  [/api|back|server/i, "api"],
  [/web|site|front|dashboard|panel|app/i, "site"],
];
const PAGES = /^(web|www|site|website|front|frontend|dashboard)$/i;
/** Ce que l'hébergeur fournit (bases, serveurs d'entrée, sauvegardes), et ce qui ne sert pas en ligne. */
const NOT_LIVE =
  /postgres|mysql|maria|mongo|redis|valkey|minio|caddy|nginx|traefik|tunnel|cloudflared|backup|adminer|playwright|test|^dev$/i;

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const fileOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const depth = (path: string) => path.split("/").length;
const usable = (path: string) =>
  depth(path) <= MAX_DEPTH && !SKIPPED.test(path) && SAFE_PATH.test(path) && !path.includes("..");
const nearest = (a: string, b: string) => depth(a) - depth(b) || a.localeCompare(b);

/** Les fichiers à lire : ceux qui listent des dépendances ou des conteneurs, les plus proches de la racine d'abord. Un
 * Dockerfile rangé dans un dossier se lit aussi, pour savoir d'où il se construit. */
export function manifestsIn(paths: readonly string[]): string[] {
  const readable = paths.filter(usable).sort(nearest);
  const compose = readable.filter((path) => COMPOSE.test(fileOf(path))).slice(0, 1);
  const manifests = readable.filter((path) => MANIFESTS.has(fileOf(path)));
  const dockerfiles = readable
    .filter((path) => fileOf(path).toLowerCase() === "dockerfile" && folderOf(path) !== "")
    .slice(0, MAX_DOCKERFILES);
  const others = [...dockerfiles, ...compose];
  return [...manifests.slice(0, MAX_FILES - others.length), ...others];
}

interface Package {
  /** Dépendances dont le programme se sert, puis celles qui servent à le construire. */
  used: string[];
  tools: string[];
  scripts: Record<string, unknown>;
  workspaces: boolean;
  /** Fait pour être importé par d'autres programmes, pas pour être lancé. */
  library: boolean;
}

function readPackage(content: string, folder: string): Package {
  const keys = (value: unknown) => (typeof value === "object" && value !== null ? Object.keys(value) : []);
  try {
    const data = JSON.parse(content) as Record<string, unknown>;
    const scripts = (
      typeof data.scripts === "object" && data.scripts !== null ? data.scripts : {}
    ) as Package["scripts"];
    const shared = /^(packages|libs?)\//.test(folder) && Boolean(data.main);
    return {
      used: keys(data.dependencies),
      tools: keys(data.devDependencies),
      scripts,
      workspaces: Boolean(data.workspaces),
      library: !scripts.start && (shared || Boolean(data.exports || data.module || data.types)),
    };
  } catch {
    return { used: [], tools: [], scripts: {}, workspaces: false, library: false };
  }
}

function packageManager(files: ReadonlySet<string>): string {
  if (files.has("pnpm-lock.yaml")) return "pnpm";
  if (files.has("yarn.lock")) return "yarn";
  return files.has("bun.lock") || files.has("bun.lockb") ? "bun" : "npm";
}

type Found = Pick<Program, "kind" | "stack" | "alwaysOn">;

function recognizePackage(names: string[], page: boolean): Found[] {
  const found: Found[] = [];
  for (const [pattern, name, kind] of NODE) {
    if (!names.some((other) => pattern.test(other))) continue;
    const served = kind === "api" && (page || names.some((other) => INTERFACE.test(other)));
    found.push(
      served
        ? { kind: "site", stack: [name, "interface web"], alwaysOn: true }
        : { kind, stack: [name], alwaysOn: kind !== "site" },
    );
  }
  return found;
}

/** Tout ce qu'un fichier de dépendances permet de reconnaître, le plus probable d'abord. */
function recognize(path: string, content: string, paths: ReadonlySet<string>, monorepo: boolean): Found[] {
  const folder = folderOf(path);
  if (fileOf(path) === "package.json") {
    const { used, tools, library, workspaces } = readPackage(content, folder);
    // À la racine d'un dépôt à plusieurs paquets, les outils servent aux autres.
    const shared = folder === "" && (monorepo || workspaces);
    const found = recognizePackage(
      shared ? used : [...used, ...tools],
      paths.has(path.replace(/[^/]+$/, "index.html")),
    );
    return library && found[0]?.kind !== "bot" ? [] : found;
  }
  return LANGUAGES.filter(({ file }) => file === fileOf(path)).flatMap(({ name, rules }) =>
    rules
      .filter(([pattern]) => pattern.test(content))
      // Hors de Node.js, même un site est un serveur.
      .map(([, tool, kind]) => ({ kind, stack: [name, tool], alwaysOn: true })),
  );
}

const guessKind = (name: string): Kind | null => NAMED.find(([pattern]) => pattern.test(name))?.[1] ?? null;

/** Un bot et un serveur web dans le même dossier : deux programmes seulement si chacun a son code à part. */
function split(folder: string, [first, ...others]: Found[], paths: readonly string[]): (Found & { part?: string })[] {
  if (!first) return [];
  const other = first.kind === "bot" ? others.find(({ kind }) => kind !== "bot") : undefined;
  if (!other) return [first];
  const inside = paths
    .filter((path) => path.startsWith(folder && `${folder}/`))
    .map((path) => path.slice(folder ? folder.length + 1 : 0));
  const part = (pattern: RegExp) => inside.map((path) => path.match(pattern)?.[2]).find(Boolean);
  const bot = part(/^(src\/|app\/)?(bot)(\/|\.\w+$)/);
  const server = part(/^(src\/|app\/)?(api|server|web|site|dashboard)(\/|\.\w+$)/);
  return bot && server
    ? [
        { ...first, part: bot },
        { ...other, part: server },
      ]
    : [first];
}

interface Container {
  name: string;
  /** `null` si rien ne le dit. */
  folder: string | null;
  dockerfile: string;
}

/** Lit la forme habituelle d'un fichier compose : le nom de chaque service construit ici, et d'où. */
function readCompose(path: string, content: string): Container[] {
  const lines = content.split(/\r?\n/).filter((line) => line.trim() && !/^\s*#/.test(line));
  const start = lines.findIndex((line) => /^services:\s*(#.*)?$/.test(line));
  if (start < 0) return [];
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const step = indentOf(lines[start + 1] ?? "");
  const found: { name: string; context?: string; dockerfile?: string }[] = [];
  let building = false;
  for (const line of lines.slice(start + 1)) {
    const indent = indentOf(line);
    if (indent < step || step === 0) break;
    const [, key = "", value = ""] = line.trim().match(/^([\w.-]+):\s*["']?([^"'#\s]*)/) ?? [];
    const current = found.at(-1);
    if (indent === step) found.push({ name: key });
    else if (current && key === "build") {
      building = value === "";
      if (value) current.context = value;
      else current.context = ".";
    } else if (current && building && (key === "context" || key === "dockerfile") && value) current[key] = value;
    else if (indent <= step * 2) building = false;
  }
  const base = folderOf(path);
  const join = (...parts: string[]) =>
    parts
      .flatMap((part) => part.split("/"))
      .filter((part) => part && part !== ".")
      .join("/");
  return found
    .filter(({ name, context }) => context !== undefined && /^[\w-]{1,30}$/.test(name) && !NOT_LIVE.test(name))
    .map(({ name, context = "", dockerfile = "Dockerfile" }) => {
      const folder = join(base, context);
      return { name, folder, dockerfile: join(folder, dockerfile) };
    });
}

/**
 * Un Dockerfile rangé dans un dossier se construit parfois depuis la racine, pour prendre du code partagé. On le voit à
 * ce qu'il copie : un fichier absent de son dossier, mais présent à la racine.
 */
function startsAtRoot(content: string, folder: string, paths: readonly string[]): boolean {
  const exists = (path: string) => paths.some((other) => other === path || other.startsWith(`${path}/`));
  return content
    .replace(/\\\r?\n/g, " ")
    .split(/\r?\n/)
    .filter((line) => /^\s*(COPY|ADD)\s/i.test(line) && !/\s--from=/i.test(line))
    .flatMap((line) =>
      line
        .trim()
        .split(/[\s,[\]"]+/)
        .slice(1)
        .filter((word) => word && !word.startsWith("--"))
        .slice(0, -1),
    )
    .map((source) => source.replace(/^\.?\//, "").replace(/\/$/, ""))
    .some((source) => source !== "" && source !== "." && !exists(`${folder}/${source}`) && exists(source));
}

/** `paths` : tous les fichiers du dépôt. `contents` : ceux de `manifestsIn`. */
export function detect(paths: readonly string[], contents: Readonly<Record<string, string>>): Detection {
  const all = new Set(paths);
  const clean = paths.filter(usable).sort(nearest);
  const dockerfiles = clean.filter((path) => DOCKERFILE.test(fileOf(path)));
  const docker = dockerfiles.length > 0 || clean.some((path) => COMPOSE.test(fileOf(path)));
  const manager = packageManager(all);
  const manifests = manifestsIn(paths);
  // Le fichier de pnpm sert aussi à régler un dépôt simple : il faut d'autres paquets pour en faire un ensemble.
  const packages = manifests.filter((path) => fileOf(path) === "package.json");
  const monorepo = all.has("pnpm-workspace.yaml") && packages.length > 1;
  const programs: Program[] = [];
  const taken = (folder: string) => programs.some((program) => program.folder === folder);

  const add = (folder: string, name: string, found: Found, build: string | null = null) => {
    const base = name.replace(/[^\w-]/g, "").slice(0, 25) || found.kind;
    let unique = base;
    for (let n = 2; programs.some((program) => program.name.toLowerCase() === unique.toLowerCase()); n++)
      unique = `${base}-${n}`;
    programs.push({ name: unique, folder, ...found, build });
  };

  for (const path of manifests) {
    const content = contents[path];
    const folder = folderOf(path);
    if (content === undefined || !MANIFESTS.has(fileOf(path)) || taken(folder)) continue;
    const builds = fileOf(path) === "package.json" && typeof readPackage(content, folder).scripts.build === "string";
    for (const { part, ...found } of split(folder, recognize(path, content, all, monorepo), clean)) {
      add(folder, part ?? (fileOf(folder) || found.kind), found, builds ? `${manager} run build` : null);
    }
  }

  // Des pages seules : à la racine, ou à côté d'un programme d'un autre langage.
  for (const path of clean.filter((entry) => fileOf(entry) === "index.html")) {
    const folder = folderOf(path);
    const plain = !clean.some(
      (entry) => folderOf(entry) === folder && LANGUAGES.some(({ file }) => file === fileOf(entry)),
    );
    const alone = folder === "" ? programs.length === 0 : PAGES.test(folder);
    if (plain && alone && !taken(folder))
      add(folder, folder || "site", { kind: "site", stack: ["Pages HTML"], alwaysOn: false });
  }

  // Les conteneurs disent comment construire un programme déjà trouvé, ou en révèlent un autre.
  const compose = Object.keys(contents).find((path) => COMPOSE.test(fileOf(path)));
  const containers = compose ? readCompose(compose, contents[compose] ?? "") : [];
  for (const path of dockerfiles) {
    const file = fileOf(path);
    // « Dockerfile » construit son dossier. « bot.Dockerfile » ne se rattache que par son nom.
    const plain = file.toLowerCase() === "dockerfile";
    const folder = plain ? folderOf(path) : null;
    const name = folder !== null ? fileOf(folder) : file.replace(/\.?dockerfile\.?/i, "");
    if (!containers.some(({ dockerfile }) => dockerfile === path)) containers.push({ name, folder, dockerfile: path });
  }
  for (const { name, folder, dockerfile } of containers) {
    if (!dockerfiles.includes(dockerfile) || NOT_LIVE.test(name)) continue;
    const same = programs.filter((program) => program.folder === folder);
    const known =
      programs.find((program) => program.name.toLowerCase() === name.toLowerCase()) ??
      (same.length === 1 && (folder !== "" || programs.length === 1) ? same[0] : undefined);
    // Un nom qui ne dit rien n'est pas une preuve : mieux vaut laisser la personne ajouter le service.
    const kind = guessKind(name);
    if (known) known.build = dockerfile;
    else if (kind) add(folder ?? "", name, { kind, stack: [], alwaysOn: true }, dockerfile);
  }

  for (const program of programs) {
    const { build, folder } = program;
    if (!build || !folder || !dockerfiles.includes(build)) continue;
    const declared = containers.find(({ dockerfile, folder: context }) => dockerfile === build && context === "");
    if (declared || startsAtRoot(contents[build] ?? "", folderOf(build), paths)) program.folder = "";
  }

  const kinds = new Set(programs.map(({ kind }) => kind));
  const [only] = programs;
  const badge = docker ? [DOCKER] : [];
  if (only) {
    return {
      kind: kinds.size === 1 ? only.kind : null,
      stack: [...(programs.length === 1 ? only.stack : []), ...badge],
      programs,
    };
  }
  const language = LANGUAGES.find(({ file }) => all.has(file))?.name;
  const name = all.has("package.json") ? (manager === "bun" ? "Bun" : "Node.js") : language;
  return { kind: null, stack: [...(name ? [name] : []), ...badge], programs };
}
