import { type Detection, detect, manifestsIn } from "./detect";
import { API, findRepository, GITHUB_HEADERS } from "./github";
import { iconsIn, iconType, MAX_CANDIDATE_BYTES } from "./icons";
import type { Member } from "./members";
import { Refusal } from "./refusal";
import { toBase64Url } from "./sessions";

/**
 * Accès de l'application elle-même. Sa clé ouvre tous les dépôts où elle est installée : pour lire du code, on
 * ne s'en sert que pour obtenir un accès à un seul dépôt, en lecture, et on le rend dès la lecture finie.
 */
export interface GithubKey {
  clientId: string;
  /** Clé privée au format PKCS#8, en base64. */
  privateKey: string;
}

/** Ce qu'on apprend d'un dépôt en le lisant. */
export type Inspection = Detection & { icons: string[] };

const MAX_FILE = 200_000;
const RAW = "application/vnd.github.raw+json";

export async function signIdentity({ clientId, privateKey }: GithubKey): Promise<string> {
  const encode = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 300, iss: clientId })}`;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const bytes = Uint8Array.from(atob(privateKey), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", bytes, algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign(algorithm.name, key, new TextEncoder().encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

export const call = (path: string, token: string, init: RequestInit = {}, accept = GITHUB_HEADERS.Accept) =>
  fetch(API + path, {
    ...init,
    headers: { ...GITHUB_HEADERS, Accept: accept, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });

/** Prête un accès en lecture à ce seul dépôt, le temps de `use`. */
async function withRepository<T>(
  key: GithubKey,
  installation: number,
  repository: number,
  use: (token: string) => Promise<T>,
): Promise<T> {
  const response = await call(`/app/installations/${installation}/access_tokens`, await signIdentity(key), {
    method: "POST",
    body: JSON.stringify({ repository_ids: [repository], permissions: { contents: "read" } }),
  });
  if (!response.ok) throw new Error(`github_installation_${response.status}`);
  const { token } = (await response.json()) as { token: string };
  try {
    return await use(token);
  } finally {
    await call("/installation/token", token, { method: "DELETE" }).catch(() => {});
  }
}

async function readProject(name: string, branch: string, token: string): Promise<Inspection> {
  const ref = encodeURIComponent(branch);
  const tree = await call(`/repos/${name}/git/trees/${ref}?recursive=1`, token);
  // Un dépôt vide n'a pas encore de fichiers à lister.
  if (tree.status === 404 || tree.status === 409) return { ...detect([], {}), icons: [] };
  if (!tree.ok) throw new Error(`github_tree_${tree.status}`);
  const { tree: entries } = (await tree.json()) as { tree?: { path?: unknown; type?: unknown; size?: unknown }[] };
  if (!Array.isArray(entries)) throw new Error("github_tree_shape");
  const sizes = new Map<string, number>();
  for (const { path, type, size } of entries) {
    if (typeof path === "string" && type === "blob") sizes.set(path, typeof size === "number" ? size : MAX_FILE + 1);
  }
  const paths = [...sizes.keys()];
  const readable = manifestsIn(paths).filter((path) => (sizes.get(path) ?? 0) <= MAX_FILE);
  const contents = await Promise.all(
    readable.map(async (path) => {
      const response = await call(`/repos/${name}/contents/${path}?ref=${ref}`, token, {}, RAW);
      if (!response.ok) throw new Error(`github_file_${response.status}`);
      return [path, await response.text()] as const;
    }),
  );
  return { ...detect(paths, Object.fromEntries(contents)), icons: iconsIn(sizes) };
}

/** Lit un dépôt de la liste de cette personne, avec un accès rendu aussitôt. */
async function open<T>(
  db: D1Database,
  key: GithubKey,
  member: Member,
  repositoryId: number,
  use: (name: string, branch: string, token: string) => Promise<T>,
): Promise<T> {
  const repository = await findRepository(db, member, repositoryId);
  if (!repository) throw new Refusal("repository_unavailable");
  try {
    return await withRepository(key, repository.installation_id, repositoryId, (token) =>
      use(repository.name, repository.default_branch, token),
    );
  } catch (error) {
    // Seulement l'étape et le statut : ni nom de dépôt, ni contenu, ni jeton.
    console.error("github_inspect_failed", error instanceof Error ? error.message : "unknown");
    throw new Refusal("github_unavailable");
  }
}

/** Devine les services et l'icône d'un dépôt. */
export const inspectRepository = (
  db: D1Database,
  key: GithubKey,
  member: Member,
  repositoryId: number,
): Promise<Inspection> => open(db, key, member, repositoryId, readProject);

/** Une image du dépôt, à condition qu'elle porte le nom d'une icône. */
export async function readRepositoryIcon(
  db: D1Database,
  key: GithubKey,
  member: Member,
  repositoryId: number,
  path: string,
): Promise<{ type: string; image: ArrayBuffer }> {
  const type = iconType(path);
  if (!type) throw new Refusal("invalid");
  return open(db, key, member, repositoryId, async (name, branch, token) => {
    const response = await call(`/repos/${name}/contents/${path}?ref=${encodeURIComponent(branch)}`, token, {}, RAW);
    if (!response.ok) throw new Error(`github_icon_${response.status}`);
    const image = await response.arrayBuffer();
    if (image.byteLength > MAX_CANDIDATE_BYTES) throw new Error("github_icon_size");
    return { type, image };
  });
}
