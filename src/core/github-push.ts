import { call, type GithubKey, signIdentity } from "./github-app";

/** Ce que GitHub dit d'une branche qui vient de changer, lu avec un accès à ce seul dépôt, rendu aussitôt. */

/** L'application GitHub Actions. Les autres laissent parfois un contrôle « en attente » pour toujours. */
const ACTIONS = 15368;
/** Au-delà, GitHub ne donne plus la liste complète des fichiers. */
const MAX_FILES = 300;

/** `none` : rien à attendre. `soon` : des workflows existent, mais aucun n'a encore démarré sur ce commit. */
export type Ci = "none" | "soon" | "running" | "ok" | "failed" | "closed";

export interface Branch {
  /** Le dernier commit de la branche, ou `null` si elle n'existe plus. */
  head: string | null;
  ci: Ci;
}

export interface Target {
  installation: number;
  repository: number;
  name: string;
  branch: string;
}

interface Suite {
  status: string | null;
  conclusion: string | null;
  head_branch: string | null;
}

/** Comme l'attente de la CI chez Railway : un échec bloque, un workflow sauté ou neutre jamais. */
export function verdict(suites: readonly Suite[]): Ci {
  if (suites.length === 0) return "soon";
  const has = (...wanted: string[]) => suites.some(({ conclusion }) => wanted.includes(conclusion ?? ""));
  if (has("failure", "timed_out", "startup_failure", "action_required", "stale")) return "failed";
  if (suites.some(({ status }) => status !== "completed")) return "running";
  return has("cancelled") && !has("success") ? "failed" : "ok";
}

/** `null` quand cette installation n'a pas (encore) accordé ce droit. */
async function openAccess(identity: string, target: Target, permissions: Record<string, "read">) {
  const response = await call(`/app/installations/${target.installation}/access_tokens`, identity, {
    method: "POST",
    body: JSON.stringify({ repository_ids: [target.repository], permissions }),
  });
  if (response.status === 422) return null;
  if (!response.ok) throw new Error(`github_push_access_${response.status}`);
  return ((await response.json()) as { token: string }).token;
}

async function withAccess<T>(token: string, use: (token: string) => Promise<T>): Promise<T> {
  try {
    return await use(token);
  } finally {
    await call("/installation/token", token, { method: "DELETE" }).catch(() => {});
  }
}

const suitesOf = (name: string, commit: string, token: string) =>
  call(`/repos/${name}/commits/${commit}/check-suites?app_id=${ACTIONS}&per_page=100`, token);

async function readCi(identity: string, target: Target, commit: string, codeToken: string): Promise<Ci> {
  const { name, branch } = target;
  const workflows = await call(`/repos/${name}/contents/.github/workflows?ref=${commit}`, codeToken);
  if (workflows.status === 404) return "none";
  if (!workflows.ok) throw new Error(`github_push_workflows_${workflows.status}`);
  const checks = await openAccess(identity, target, { checks: "read" });
  // Un dépôt public montre sa CI à tout le monde : le droit n'y manque pas.
  const response = await (checks
    ? withAccess(checks, (token) => suitesOf(name, commit, token))
    : suitesOf(name, commit, codeToken));
  if (response.status === 403 || response.status === 404) return "closed";
  if (!response.ok) throw new Error(`github_push_checks_${response.status}`);
  const { check_suites: suites } = (await response.json()) as { check_suites?: Suite[] };
  if (!Array.isArray(suites)) throw new Error("github_push_checks_shape");
  return verdict(suites.filter(({ head_branch: on }) => on === branch));
}

/** Les fichiers changés depuis `base`. `null` : impossible à dire avec certitude, donc tout a pu changer. */
async function readChanges(name: string, base: string, head: string, token: string): Promise<string[] | null> {
  const response = await call(`/repos/${name}/compare/${base}...${head}?per_page=100`, token);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`github_push_compare_${response.status}`);
  const { status, files } = (await response.json()) as {
    status?: string;
    files?: { filename: string; previous_filename?: string }[];
  };
  // Après un push forcé, la comparaison ne montre pas ce qui a disparu.
  if ((status !== "ahead" && status !== "identical") || !Array.isArray(files) || files.length >= MAX_FILES) return null;
  return files.flatMap(({ filename, previous_filename: before }) => (before ? [filename, before] : [filename]));
}

/**
 * Lit la branche, puis sa CI si le projet l'attend. `decide` ne lit les fichiers changés que s'il en a besoin.
 */
export async function readBranch<T>(
  key: GithubKey,
  target: Target,
  waitCi: boolean,
  decide: (branch: Branch, changes: (base: string) => Promise<string[] | null>) => Promise<T>,
): Promise<T> {
  const identity = await signIdentity(key);
  const access = await openAccess(identity, target, { contents: "read" });
  if (!access) throw new Error("github_push_access_422");
  return withAccess(access, async (token) => {
    const response = await call(`/repos/${target.name}/branches/${encodeURIComponent(target.branch)}`, token);
    if (response.status === 404) return decide({ head: null, ci: "none" }, async () => null);
    if (!response.ok) throw new Error(`github_push_branch_${response.status}`);
    const head = ((await response.json()) as { commit?: { sha?: unknown } }).commit?.sha;
    if (!isCommit(head)) throw new Error("github_push_branch_shape");
    const ci = waitCi ? await readCi(identity, target, head, token) : "none";
    const read = new Map<string, Promise<string[] | null>>();
    return decide({ head, ci }, (base) => {
      const known = read.get(base) ?? readChanges(target.name, base, head, token);
      read.set(base, known);
      return known;
    });
  });
}

export const isCommit = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
