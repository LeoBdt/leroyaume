import { type Detection, detect, READ_FILES } from "./detect";
import { API, findRepository, GITHUB_HEADERS } from "./github";
import type { Member } from "./members";
import { Refusal } from "./refusal";
import { toBase64Url } from "./sessions";

/**
 * Accès de l'application elle-même. Sa clé ouvre tous les dépôts où elle est installée : on ne s'en sert que
 * pour obtenir un accès à un seul dépôt, en lecture, et on le rend dès la lecture finie.
 */
export interface GithubKey {
  clientId: string;
  /** Clé privée au format PKCS#8, en base64. */
  privateKey: string;
}

const MAX_FILE = 200_000;

async function signIdentity({ clientId, privateKey }: GithubKey): Promise<string> {
  const encode = (value: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 300, iss: clientId })}`;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const bytes = Uint8Array.from(atob(privateKey), (character) => character.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", bytes, algorithm, false, ["sign"]);
  const signature = await crypto.subtle.sign(algorithm.name, key, new TextEncoder().encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

const call = (path: string, token: string, init: RequestInit = {}, accept = GITHUB_HEADERS.Accept) =>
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

async function readRoot(name: string, branch: string, token: string): Promise<Detection> {
  const path = (file: string) => `/repos/${name}/contents/${file}?ref=${encodeURIComponent(branch)}`;
  const listing = await call(path(""), token);
  // Un dépôt vide n'a pas de racine à lire.
  if (listing.status === 404) return detect([], {});
  if (!listing.ok) throw new Error(`github_contents_${listing.status}`);
  const entries = (await listing.json()) as { name?: unknown; type?: unknown; size?: unknown }[];
  if (!Array.isArray(entries)) throw new Error("github_contents_shape");
  const files = entries.filter(({ name: file, type }) => typeof file === "string" && type === "file");
  const readable = files.filter(
    ({ name: file, size }) => READ_FILES.includes(file as string) && typeof size === "number" && size <= MAX_FILE,
  );
  const contents = await Promise.all(
    readable.map(async ({ name: file }) => {
      const response = await call(path(file as string), token, {}, "application/vnd.github.raw+json");
      if (!response.ok) throw new Error(`github_file_${response.status}`);
      return [file as string, await response.text()] as const;
    }),
  );
  return detect(
    files.map(({ name: file }) => file as string),
    Object.fromEntries(contents),
  );
}

/** Devine le type d'un dépôt de la liste de cette personne. */
export async function inspectRepository(
  db: D1Database,
  key: GithubKey,
  member: Member,
  repositoryId: number,
): Promise<Detection> {
  const repository = await findRepository(db, member, repositoryId);
  if (!repository) throw new Refusal("repository_unavailable");
  try {
    return await withRepository(key, repository.installation_id, repositoryId, (token) =>
      readRoot(repository.name, repository.default_branch, token),
    );
  } catch (error) {
    // Seulement l'étape et le statut : ni nom de dépôt, ni contenu, ni jeton.
    console.error("github_inspect_failed", error instanceof Error ? error.message : "unknown");
    throw new Refusal("github_unavailable");
  }
}
