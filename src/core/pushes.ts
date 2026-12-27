import { auditStatement } from "./audit";
import { launchService, type PushReason } from "./deployments";
import { isId } from "./github";
import type { GithubKey } from "./github-app";
import { isCommit, readBranch } from "./github-push";
import type { HostAccess } from "./host-accounts";
import { findMember } from "./members";
import { changesService } from "./project-rules";
import { load, type Project } from "./projects";
import { Refusal, type RefusalCode } from "./refusal";

/**
 * Déploiement à chaque push. GitHub prévient, le site relit tout avant d'agir : la branche, sa CI et les droits du
 * propriétaire. Une annonce rejouée ou perdue ne fait donc jamais déployer autre chose que le dernier commit.
 */

const MINUTE = 60_000;
/** Plus long qu'un passage complet. */
const TURN = 90_000;
/** Le temps qu'un workflow démarre après un push. Passé ce délai, aucun n'est prévu pour ce commit. */
const CI_STARTS = 3 * MINUTE;
/** Comme chez Railway. */
const CI_MAX = 120 * MINUTE;
/** Un passage a un nombre limité d'appels : le reste part au suivant. */
const LAUNCHES = 2;
const DUE = 3;

export type Notice =
  | { kind: "push"; repository: number; installation: number; branch: string; commit: string }
  | { kind: "checks"; repository: number; commit: string };

/** Ce qu'une annonce de GitHub, déjà authentifiée, apprend d'utile. `null` : rien. */
export function parseNotice(event: string | null, body: unknown): Notice | null {
  const {
    repository,
    installation,
    ref,
    after,
    deleted,
    action,
    check_suite: suite,
  } = (body ?? {}) as {
    repository?: { id?: unknown };
    installation?: { id?: unknown };
    ref?: unknown;
    after?: unknown;
    deleted?: unknown;
    action?: unknown;
    check_suite?: { head_sha?: unknown };
  };
  if (!isId(repository?.id)) return null;
  if (event === "check_suite" && action === "completed" && isCommit(suite?.head_sha)) {
    return { kind: "checks", repository: repository.id, commit: suite.head_sha };
  }
  if (event !== "push" || deleted === true || !isId(installation?.id) || !isCommit(after)) return null;
  const branch = typeof ref === "string" && ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
  return branch
    ? { kind: "push", repository: repository.id, installation: installation.id, branch, commit: after }
    : null;
}

/** Note l'annonce, et renvoie les projets à faire avancer. */
export async function noteNotice(db: D1Database, notice: Notice): Promise<string[]> {
  const statement =
    notice.kind === "push"
      ? db
          .prepare(
            `INSERT INTO pushes (project_id, installation_id, commit_id, pushed_at)
             SELECT id, ?, ?, ? FROM projects
             WHERE repository_id = ? AND branch = ? AND auto_deploy = 1 AND deleted_at IS NULL AND host IS NOT NULL
             ON CONFLICT (project_id) DO UPDATE SET installation_id = excluded.installation_id,
               commit_id = excluded.commit_id, pushed_at = excluded.pushed_at, state = 'waiting', reason = NULL, next_at = 0
             RETURNING project_id`,
          )
          .bind(notice.installation, notice.commit, Date.now(), notice.repository, notice.branch)
      : db
          .prepare(
            // Un workflow relancé après un échec peut débloquer le même commit.
            `UPDATE pushes SET state = 'waiting', next_at = 0
             WHERE commit_id = ? AND (state = 'waiting' OR reason IN ('ci_failed', 'ci_timeout', 'ci_closed'))
               AND project_id IN (SELECT id FROM projects WHERE repository_id = ?)
             RETURNING project_id`,
          )
          .bind(notice.commit, notice.repository);
  const { results } = await statement.all<{ project_id: string }>();
  return results.map(({ project_id: id }) => id);
}

interface Row {
  installation_id: number;
  commit_id: string;
  pushed_at: number;
  reason: PushReason | null;
}

interface Last {
  service_id: string;
  status: string;
  commit_id: string | null;
  /** Le dernier commit qui a marché : c'est depuis lui qu'on regarde ce qui a changé. */
  good: string | null;
}

/** L'issue d'un passage. `done` : plus rien à faire pour ce push. */
type Step =
  | { kind: "done" }
  | { kind: "wait"; reason: PushReason | null; delay: number; launched?: boolean }
  | { kind: "blocked"; reason: PushReason };

/** Ces refus passent tout seuls. */
const PASSING: readonly RefusalCode[] = ["deploying", "host_busy", "host_down", "github_unavailable", "conflict"];

/** Fait avancer le push d'un projet. Renvoie `true` si un déploiement est parti. */
export async function advance(
  db: D1Database,
  key: GithubKey,
  access: HostAccess,
  founders: readonly string[],
  id: string,
): Promise<boolean> {
  const now = Date.now();
  // Un seul passage à la fois. Un nouveau push remet `next_at` à zéro : il n'attend pas la fin de celui-ci.
  const row = await db
    .prepare(
      `UPDATE pushes SET next_at = ? WHERE project_id = ? AND state = 'waiting' AND next_at <= ?
       RETURNING installation_id, commit_id, pushed_at, reason`,
    )
    .bind(now + TURN, id, now)
    .first<Row>();
  if (!row) return false;
  const target = await db
    .prepare("SELECT owner_id, repository_id, wait_ci FROM projects WHERE id = ? AND deleted_at IS NULL")
    .bind(id)
    .first<{ owner_id: string; repository_id: number | null; wait_ci: number }>();
  const owner = target && (await findMember(db, founders, target.owner_id));
  const project = owner && (await load(db, owner, id)).project;

  const mine = "WHERE project_id = ? AND commit_id = ?";
  const drop = (commit: string) => db.prepare(`DELETE FROM pushes ${mine}`).bind(id, commit).run();
  const { repository, settings } = project ?? {};
  if (!owner || !project || !repository || !settings?.autoDeploy || !target.repository_id) {
    await drop(row.commit_id);
    return false;
  }
  if (owner.suspended) return block(db, id, owner.id, row.commit_id, "forbidden");

  let { commit_id: commit, pushed_at: pushedAt } = row;
  let step: Step;
  try {
    const where = {
      installation: row.installation_id,
      repository: target.repository_id,
      name: repository,
      branch: settings.branch,
    };
    step = await readBranch(key, where, settings.waitCi, async ({ head, ci }, changes): Promise<Step> => {
      if (!head) return { kind: "done" };
      if (head !== commit) {
        // Une annonce s'est perdue, ou un autre push vient d'arriver : c'est le dernier commit qui compte.
        const moved = await db
          .prepare(`UPDATE pushes SET commit_id = ?, pushed_at = ? ${mine}`)
          .bind(head, now, id, commit)
          .run();
        if (moved.meta.changes === 0) return { kind: "done" };
        [commit, pushedAt] = [head, now];
      }
      const age = Date.now() - pushedAt;
      if (ci === "failed") return { kind: "blocked", reason: "ci_failed" };
      if (ci === "running" || ci === "closed" || (ci === "soon" && age < CI_STARTS)) {
        const reason = ci === "closed" ? "ci_closed" : "ci";
        if (age > CI_MAX) return { kind: "blocked", reason: ci === "closed" ? "ci_closed" : "ci_timeout" };
        // GitHub prévient à la fin de la CI. Relire de temps en temps rattrape une annonce perdue.
        return { kind: "wait", reason, delay: age < 15 * MINUTE ? MINUTE : 5 * MINUTE };
      }
      const services = await outdated(db, project, head, changes);
      for (const service of services.slice(0, LAUNCHES)) {
        await launchService(db, access, founders, { id: owner.id, pushed: head }, project, service);
      }
      return services.length > LAUNCHES
        ? { kind: "wait", reason: null, delay: MINUTE / 2, launched: true }
        : services.length > 0
          ? { kind: "wait", reason: null, delay: 0, launched: true }
          : { kind: "done" };
    });
  } catch (error) {
    if (!(error instanceof Refusal)) {
      // Seulement l'étape et le statut : ni nom de dépôt, ni jeton.
      console.error("push_failed", error instanceof Error ? error.message : "unknown");
    }
    const code = error instanceof Refusal ? error.code : "github_unavailable";
    step =
      PASSING.includes(code) && Date.now() - pushedAt < CI_MAX
        ? { kind: "wait", reason: code, delay: MINUTE }
        : { kind: "blocked", reason: code };
  }

  if (step.kind === "blocked") return block(db, id, owner.id, commit, step.reason);
  if (step.kind === "done" || (step.launched && step.delay === 0)) await drop(commit);
  else {
    await db
      .prepare(`UPDATE pushes SET reason = ?, next_at = ? ${mine} AND state = 'waiting' AND next_at > 0`)
      .bind(step.reason, Date.now() + step.delay, id, commit)
      .run();
  }
  return step.kind === "wait" && step.launched === true;
}

async function block(db: D1Database, id: string, ownerId: string, commit: string, reason: PushReason): Promise<false> {
  const blocked = await db
    .prepare("UPDATE pushes SET state = 'blocked', reason = ? WHERE project_id = ? AND commit_id = ? AND next_at > 0")
    .bind(reason, id, commit)
    .run();
  if (blocked.meta.changes > 0) {
    await auditStatement(db, {
      actorId: ownerId,
      action: "project.push",
      projectId: id,
      outcome: "failed",
      detail: { commit: commit.slice(0, 7), reason },
    }).run();
  }
  return false;
}

/**
 * Les services que ce commit doit mettre à jour. Un service jamais déployé attend qu'une personne le lance, et un
 * service arrêté reste arrêté.
 */
async function outdated(
  db: D1Database,
  project: Project,
  head: string,
  changes: (base: string) => Promise<string[] | null>,
): Promise<Project["services"][number][]> {
  const { results } = await db
    .prepare(
      `SELECT d.service_id, d.status, d.commit_id,
         (SELECT g.commit_id FROM deployments g WHERE g.service_id = d.service_id AND g.status IN ('ok', 'removed')
            AND g.commit_id IS NOT NULL ORDER BY g.created_at DESC, g.rowid DESC LIMIT 1) AS good
       FROM deployments d WHERE d.project_id = ?1 AND d.rowid = (SELECT l.rowid FROM deployments l
         WHERE l.service_id = d.service_id ORDER BY l.created_at DESC, l.rowid DESC LIMIT 1)`,
    )
    .bind(project.id)
    .all<Last>();
  const found: Project["services"][number][] = [];
  for (const service of project.services) {
    const last = results.find(({ service_id: known }) => known === service.id);
    if (!last || last.status === "removed" || last.commit_id === head) continue;
    const files = service.watch && last.good ? await changes(last.good) : null;
    if (files === null || changesService(service.watch ?? "", files)) found.push(service);
  }
  return found;
}

/** Travail régulier : ce que GitHub n'a pas annoncé, et ce qui attendait un hébergeur. */
export async function advanceDue(
  db: D1Database,
  key: GithubKey,
  access: HostAccess,
  founders: readonly string[],
): Promise<void> {
  const { results } = await db
    .prepare("SELECT project_id FROM pushes WHERE state = 'waiting' AND next_at <= ? ORDER BY next_at LIMIT ?")
    .bind(Date.now(), DUE)
    .all<{ project_id: string }>();
  for (const { project_id: id } of results) {
    try {
      if (await advance(db, key, access, founders, id)) return;
    } catch (error) {
      console.error("push_failed", error instanceof Refusal ? error.code : error instanceof Error ? error.name : "?");
    }
  }
}
