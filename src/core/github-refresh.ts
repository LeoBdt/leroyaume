import { auditStatement } from "./audit";
import { type Found, isId, isLogin, PER_PAGE, toRepository } from "./github";
import { call, type GithubKey, signIdentity } from "./github-app";
import type { Member } from "./members";
import { Refusal } from "./refusal";

/**
 * Relit la liste des dépôts d'un membre sans repasser par GitHub, avec la clé de l'application. L'accès demandé ne
 * permet pas de lire du code, et il est rendu aussitôt. Ce que la clé voit n'est pas ce que la personne peut
 * modifier : chaque droit est confirmé par GitHub, pour l'identifiant de compte prouvé à la liaison.
 */

/** Un Worker a 50 appels extérieurs par requête : il en reste assez pour rendre chaque accès. */
const MAX_CALLS = 36;

interface Account {
  github_id: number;
  login: string;
  complete: number;
  synced_at: number;
}

interface Installation {
  id: number;
  /** Nom actuel du compte quand l'installation est celle de la personne, `null` sinon. */
  owner: string | null;
  all: boolean;
}

type Ask = (path: string, token: string, init?: RequestInit) => Promise<Record<string, unknown> | null>;

/** Appels comptés. `null` quand GitHub répond que la chose n'existe pas ou plus. */
function limitedAsk(): Ask {
  let calls = 0;
  return async (path, token, init) => {
    if (++calls > MAX_CALLS) throw new Refusal("github_reconnect");
    const response = await call(path, token, init);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`github_refresh_${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  };
}

function toInstallation(value: Record<string, unknown> | null, githubId: number): Installation | null {
  if (!value || !isId(value.id) || value.suspended_at) return null;
  const { id, login } = (value.account ?? {}) as { id?: unknown; login?: unknown };
  const owner = id === githubId && isLogin(login) ? login : null;
  return { id: value.id, owner, all: value.repository_selection === "all" };
}

/** Les installations déjà connues de la personne, et celle de son propre compte. */
async function findInstallations(ask: Ask, identity: string, account: Account, known: number[]) {
  const own = toInstallation(await ask(`/users/${account.login}/installation`, identity), account.github_id);
  const others = await Promise.all(
    known
      .filter((id) => id !== own?.id)
      .map(async (id) => toInstallation(await ask(`/app/installations/${id}`, identity), account.github_id)),
  );
  // Le nom du compte a pu passer à quelqu'un d'autre : son installation ne compte que si l'identifiant est le bon.
  return [own?.owner ? own : null, ...others].filter((installation) => installation !== null);
}

async function canWrite(ask: Ask, token: string, repository: Found, account: Account): Promise<boolean> {
  const answer = await ask(`/repos/${repository.name}/collaborators/${account.login}/permission`, token);
  const sameAccount = (answer?.user as { id?: unknown } | null | undefined)?.id === account.github_id;
  return sameAccount && (answer?.permission === "admin" || answer?.permission === "write");
}

async function readInstallation(ask: Ask, identity: string, installation: Installation, account: Account) {
  const access = await ask(`/app/installations/${installation.id}/access_tokens`, identity, {
    method: "POST",
    body: JSON.stringify({ permissions: { metadata: "read" } }),
  });
  if (!access) return [];
  const token = access.token as string;
  try {
    const listed: Found[] = [];
    for (let page = 1; ; page++) {
      const body = await ask(`/installation/repositories?per_page=${PER_PAGE}&page=${page}`, token);
      if (!Array.isArray(body?.repositories)) throw new Error("github_repositories_shape");
      for (const value of body.repositories) {
        const repository = toRepository(value, installation.id);
        // Sur son propre compte, la personne est propriétaire de tout.
        const owned = installation.owner && value?.owner?.id === account.github_id;
        if (repository && (owned || !installation.owner)) listed.push(repository);
      }
      if (body.repositories.length < PER_PAGE) break;
    }
    if (installation.owner) return listed;
    const allowed = await Promise.all(listed.map((repository) => canWrite(ask, token, repository, account)));
    return listed.filter((_, index) => allowed[index]);
  } finally {
    await call("/installation/token", token, { method: "DELETE" }).catch(() => {});
  }
}

/** Actualise la liste, ou refuse avec `github_reconnect` s'il faut repasser par GitHub pour être sûr. */
export async function refreshGithub(db: D1Database, key: GithubKey, member: Member): Promise<void> {
  const [accounts, installed] = await db.batch([
    db.prepare("SELECT github_id, login, complete, synced_at FROM github_accounts WHERE member_id = ?").bind(member.id),
    db.prepare("SELECT DISTINCT installation_id AS id FROM github_repositories WHERE member_id = ?").bind(member.id),
  ]);
  const account = accounts?.results[0] as Account | undefined;
  if (!account?.complete) throw new Refusal("github_reconnect");
  const known = ((installed?.results ?? []) as { id: number }[]).map(({ id }) => id);

  const repositories = new Map<number, Found>();
  let all = false;
  try {
    const ask = limitedAsk();
    const identity = await signIdentity(key);
    const installations = await findInstallations(ask, identity, account, known);
    // Un compte renommé garde son identifiant : son installation donne son nom actuel.
    account.login = installations.find(({ owner }) => owner)?.owner ?? account.login;
    for (const installation of installations) {
      if (installation.all) all = true;
      for (const repository of await readInstallation(ask, identity, installation, account)) {
        repositories.set(repository.id, repository);
      }
    }
  } catch (error) {
    if (error instanceof Refusal) throw error;
    // Seulement l'étape et le statut : ni nom de dépôt, ni jeton.
    console.error("github_refresh_failed", error instanceof Error ? error.message : "unknown");
    throw new Refusal("github_unavailable");
  }
  // Plus rien de visible : application retirée, ou compte renommé. Seul GitHub peut le dire.
  if (repositories.size === 0) throw new Refusal("github_reconnect");

  // La liste n'est remplacée que si le compte n'a été ni retiré ni relié à nouveau entre-temps.
  const now = Math.max(Date.now(), account.synced_at + 1);
  const current = "EXISTS (SELECT 1 FROM github_accounts WHERE member_id = ?1 AND github_id = ?2 AND synced_at = ?3)";
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE github_accounts SET synced_at = ?3, all_repositories = ?4, login = ?6
         WHERE member_id = ?1 AND github_id = ?2 AND synced_at = ?5`,
      )
      .bind(member.id, account.github_id, now, all ? 1 : 0, account.synced_at, account.login),
    db
      .prepare(`DELETE FROM github_repositories WHERE member_id = ?1 AND ${current}`)
      .bind(member.id, account.github_id, now),
    db
      .prepare(
        `INSERT INTO github_repositories (member_id, repository_id, installation_id, name, private, default_branch)
         SELECT ?1, value ->> 'id', value ->> 'installation', value ->> 'name', value ->> 'private',
           value ->> 'defaultBranch' FROM json_each(?4) WHERE ${current}`,
      )
      .bind(member.id, account.github_id, now, JSON.stringify([...repositories.values()])),
    auditStatement(
      db,
      { actorId: member.id, action: "github.refresh", outcome: "ok", detail: { repositories: repositories.size } },
      { table: "github_accounts", id: member.id, revision: now },
    ),
  ]);
  if (!updated?.meta.changes) throw new Refusal("conflict");
}
