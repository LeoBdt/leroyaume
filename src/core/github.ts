import { auditStatement } from "./audit";
import type { Member } from "./members";
import { cleanBranch, cleanRepository } from "./project-rules";
import { sha256 } from "./sessions";

/**
 * Dépôts GitHub d'un membre. Le jeton reçu sert à lire la liste, puis il est révoqué : rien n'est gardé. La
 * liste ne contient que des dépôts où l'application est installée et où la personne a le droit d'écrire.
 */

export const API = "https://api.github.com";
export const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "leroyaume",
  "X-GitHub-Api-Version": "2022-11-28",
};
export const PER_PAGE = 100;
/** Un Worker a un nombre limité d'appels par requête. */
const MAX_PAGES = 20;
/** Passé ce délai, la liste ne prouve plus rien : la personne a pu perdre l'accès à un dépôt. */
export const LIST_SECONDS = 24 * 60 * 60;

export interface GithubApp {
  clientId: string;
  clientSecret: string;
}

export interface Repository {
  id: number;
  name: string;
  private: boolean;
  defaultBranch: string;
}

export interface GithubAccount {
  login: string;
  syncedAt: number;
  /** Faux si la personne a trop de dépôts pour qu'ils soient tous lus. */
  complete: boolean;
  /** Vrai si l'application a été autorisée sur tous les dépôts d'un compte. */
  allRepositories: boolean;
  /** Vrai s'il faut actualiser la liste avant de choisir un dépôt. */
  expired: boolean;
}

export async function authorizeUrl(
  app: GithubApp,
  redirectUri: string,
  state: string,
  verifier: string,
): Promise<string> {
  const query = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: await sha256(verifier),
    code_challenge_method: "S256",
  });
  return `https://github.com/login/oauth/authorize?${query}`;
}

export interface Found extends Repository {
  installation: number;
}

export const isLogin = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,100}$/.test(value);
export const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/** Tout ce qui vient de GitHub est vérifié : un dépôt à la forme inattendue est ignoré. */
export function toRepository(value: unknown, installation: number): Found | null {
  const { id, full_name, private: isPrivate, default_branch } = (value ?? {}) as Record<string, unknown>;
  const name = cleanRepository(full_name);
  if (!isId(id) || !name) return null;
  return { id, name, private: isPrivate !== false, defaultBranch: cleanBranch(default_branch) ?? "main", installation };
}

async function readRepositories(get: (path: string) => Promise<Record<string, unknown>>) {
  const { installations, total_count: installed } = await get(`/user/installations?per_page=${PER_PAGE}`);
  if (!Array.isArray(installations)) throw new Error("github_installations_shape");
  const found = new Map<number, Found>();
  const complete = Number(installed) <= installations.length;
  let allRepositories = false;
  let pages = 0;
  for (const { id, suspended_at, repository_selection } of installations as Record<string, unknown>[]) {
    if (!isId(id) || suspended_at) continue;
    if (repository_selection === "all") allRepositories = true;
    for (let page = 1; ; page++) {
      if (++pages > MAX_PAGES) return { repositories: [...found.values()], complete: false, allRepositories };
      const body = await get(`/user/installations/${id}/repositories?per_page=${PER_PAGE}&page=${page}`);
      if (!Array.isArray(body.repositories)) throw new Error("github_repositories_shape");
      for (const value of body.repositories) {
        const repository = toRepository(value, id);
        // Lus avec le jeton de la personne, ces droits sont les siens.
        if (repository && value?.permissions?.push === true) found.set(repository.id, repository);
      }
      if (body.repositories.length < PER_PAGE) break;
    }
  }
  return { repositories: [...found.values()], complete, allRepositories };
}

/** Échange le code contre la liste des dépôts, et la garde. */
export async function connectGithub(
  db: D1Database,
  app: GithubApp,
  member: Member,
  redirectUri: string,
  code: string,
  verifier: string,
): Promise<void> {
  const exchange = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { ...GITHUB_HEADERS, Accept: "application/json" },
    body: new URLSearchParams({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!exchange.ok) throw new Error(`github_token_${exchange.status}`);
  // GitHub répond 200 même quand il refuse le code.
  const { access_token: token } = (await exchange.json()) as { access_token?: unknown };
  if (typeof token !== "string" || !token) throw new Error("github_token_refused");

  try {
    const get = async (path: string) => {
      const response = await fetch(API + path, {
        headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`github_api_${response.status}`);
      return (await response.json()) as Record<string, unknown>;
    };
    const { id, login } = await get("/user");
    if (!isId(id) || !isLogin(login)) throw new Error("github_user_shape");
    const { repositories, complete, allRepositories } = await readRepositories(get);
    await db.batch([
      // Les anciens dépôts partent avec l'ancien compte.
      db.prepare("DELETE FROM github_accounts WHERE member_id = ?").bind(member.id),
      db
        .prepare(
          `INSERT INTO github_accounts (member_id, github_id, login, complete, all_repositories, synced_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(member.id, id, login, complete ? 1 : 0, allRepositories ? 1 : 0, Date.now()),
      db
        .prepare(
          `INSERT INTO github_repositories (member_id, repository_id, installation_id, name, private, default_branch)
           SELECT ?1, value ->> 'id', value ->> 'installation', value ->> 'name', value ->> 'private',
             value ->> 'defaultBranch' FROM json_each(?2)`,
        )
        .bind(member.id, JSON.stringify(repositories)),
      auditStatement(db, {
        actorId: member.id,
        action: "github.connect",
        outcome: "ok",
        detail: { repositories: repositories.length },
      }),
    ]);
  } finally {
    await fetch(`${API}/applications/${app.clientId}/token`, {
      method: "DELETE",
      headers: { ...GITHUB_HEADERS, Authorization: `Basic ${btoa(`${app.clientId}:${app.clientSecret}`)}` },
      body: JSON.stringify({ access_token: token }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
  }
}

export async function disconnectGithub(db: D1Database, member: Member): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM github_accounts WHERE member_id = ?").bind(member.id),
    auditStatement(db, { actorId: member.id, action: "github.disconnect", outcome: "ok" }),
  ]);
}

const oldestValid = (): number => Date.now() - LIST_SECONDS * 1000;

/** Le compte relié et ses dépôts. Chacun ne lit que les siens. */
export async function readGithub(
  db: D1Database,
  member: Member,
): Promise<{ account: GithubAccount | null; repositories: Repository[] }> {
  const [accounts, listed] = await db.batch([
    db
      .prepare("SELECT login, complete, all_repositories, synced_at FROM github_accounts WHERE member_id = ?")
      .bind(member.id),
    db
      .prepare(
        `SELECT repository_id, name, private, default_branch FROM github_repositories
         WHERE member_id = ? ORDER BY name`,
      )
      .bind(member.id),
  ]);
  const row = accounts?.results[0] as
    | { login: string; complete: number; all_repositories: number; synced_at: number }
    | undefined;
  if (!row) return { account: null, repositories: [] };
  const expired = row.synced_at < oldestValid();
  const account = {
    login: row.login,
    syncedAt: row.synced_at,
    complete: row.complete === 1,
    allRepositories: row.all_repositories === 1,
    expired,
  };
  if (expired) return { account, repositories: [] };
  const results = (listed?.results ?? []) as {
    repository_id: number;
    name: string;
    private: number;
    default_branch: string;
  }[];
  const repositories = results.map((repository) => ({
    id: repository.repository_id,
    name: repository.name,
    private: repository.private === 1,
    defaultBranch: repository.default_branch,
  }));
  return { account, repositories };
}

/** Un dépôt de la liste de cette personne, si elle est à jour. */
export const findRepository = (db: D1Database, member: Member, id: number) =>
  db
    .prepare(
      `SELECT r.name, r.installation_id, r.default_branch FROM github_repositories r
       JOIN github_accounts a ON a.member_id = r.member_id
       WHERE r.member_id = ? AND r.repository_id = ? AND a.synced_at >= ?`,
    )
    .bind(member.id, id, oldestValid())
    .first<{ name: string; installation_id: number; default_branch: string }>();

/** Colonnes qui rattachent un projet à ce dépôt, ou `null` si la personne n'a pas prouvé qu'elle y a accès. */
export async function linkRepository(
  db: D1Database,
  member: Member,
  name: string | null,
): Promise<{ repository: string | null; repository_id: number | null; installation_id: number | null } | null> {
  if (name === null) return { repository: null, repository_id: null, installation_id: null };
  return db
    .prepare(
      `SELECT r.name AS repository, r.repository_id, r.installation_id FROM github_repositories r
       JOIN github_accounts a ON a.member_id = r.member_id
       WHERE r.member_id = ? AND r.name = ? AND a.synced_at >= ?`,
    )
    .bind(member.id, name, oldestValid())
    .first();
}
