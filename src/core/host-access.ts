import { auditStatement } from "./audit";
import { type HostAccess, sealPlace } from "./host-accounts";
import { HOST_MODULES, type HostId } from "./hosts";
import { AccessLost } from "./hosts/contract";
import { Refusal } from "./refusal";
import { seal, unseal } from "./seal";

/**
 * De quoi agir sur un compte d'hébergeur. L'accès durable s'échange contre un accès court, réutilisé tant qu'il vaut.
 * L'hébergeur remplace l'accès durable à chaque échange, et présenter l'ancien lui fait tout couper : un compte n'a
 * donc jamais deux échanges en même temps, même si deux demandes arrivent ensemble.
 */

/** Un accès court qui expire dans moins d'une minute ne sert plus. */
const MARGIN = 60_000;
/** Durée réservée à un échange : plus longue que l'attente d'une réponse de l'hébergeur. */
const HOLD = 20_000;
const WAITS = 12;
const WAIT = 500;

export interface AccountUse {
  host: HostId;
  /** `null` : le compte commun du Royaume. */
  memberId: string | null;
  /** Qui demande, pour le journal. */
  actorId: string;
}

interface Row {
  id: string;
  token: string;
  access: string | null;
  access_until: number;
  renewing_until: number;
  lost_at: number | null;
}

const accessPlace = (use: AccountUse) => `${sealPlace(use.host, use.memberId)}:court`;

/** Le compte d'un membre suspendu ne sert plus, comme s'il n'était pas relié. */
const read = (db: D1Database, { host, memberId }: AccountUse) =>
  db
    .prepare(
      `SELECT a.id, a.token, a.access, a.access_until, a.renewing_until, a.lost_at
       FROM host_accounts a LEFT JOIN members m ON m.id = a.member_id
       WHERE a.host = ? AND a.member_id IS ? AND (a.member_id IS NULL OR m.suspended_at IS NULL)`,
    )
    .bind(host, memberId)
    .first<Row>();

/** Rend un accès court au compte. `pause` n'est remplacée que par les tests. */
export async function openHostAccess(
  db: D1Database,
  access: HostAccess,
  use: AccountUse,
  pause: (milliseconds: number) => Promise<unknown> = (milliseconds) => scheduler.wait(milliseconds),
): Promise<string> {
  const app = access.apps[use.host];
  if (!app) throw new Refusal("host_unavailable");

  for (let attempt = 0; attempt < WAITS; attempt++) {
    const row = await read(db, use);
    if (!row) throw new Refusal("host_missing");
    if (row.lost_at !== null) throw new Refusal("host_relink");
    const now = Date.now();
    if (row.access && row.access_until - MARGIN > now) return unseal(access.key, accessPlace(use), row.access);

    // Réserve l'échange. L'accès durable lu doit être encore celui de la base : sinon quelqu'un vient de finir.
    const held = await db
      .prepare("UPDATE host_accounts SET renewing_until = ? WHERE id = ? AND token = ? AND renewing_until < ?")
      .bind(now + HOLD, row.id, row.token, now)
      .run();
    if (held.meta.changes === 0) {
      await pause(WAIT);
      continue;
    }
    return renew(db, access, use, row);
  }
  throw new Refusal("host_down");
}

async function renew(db: D1Database, access: HostAccess, use: AccountUse, row: Row): Promise<string> {
  const app = access.apps[use.host];
  if (!app) throw new Refusal("host_unavailable");
  // Chaque écriture vise l'accès durable lu : un compte relié de nouveau entre-temps n'est pas touché.
  const mine = "WHERE id = ? AND token = ?";
  try {
    const renewed = await HOST_MODULES[use.host].renew(
      app,
      await unseal(access.key, sealPlace(use.host, use.memberId), row.token),
    );
    const kept = await db
      .prepare(`UPDATE host_accounts SET token = ?, access = ?, access_until = ?, renewing_until = 0 ${mine}`)
      .bind(
        await seal(access.key, sealPlace(use.host, use.memberId), renewed.token),
        await seal(access.key, accessPlace(use), renewed.access),
        Date.now() + renewed.lifetime * 1000,
        row.id,
        row.token,
      )
      .run();
    if (kept.meta.changes === 0) throw new Refusal("host_down");
    return renewed.access;
  } catch (error) {
    if (error instanceof Refusal) throw error;
    if (error instanceof AccessLost) {
      await db.batch([
        db
          .prepare(`UPDATE host_accounts SET lost_at = ?, access = NULL, access_until = 0, renewing_until = 0 ${mine}`)
          .bind(Date.now(), row.id, row.token),
        auditStatement(db, {
          actorId: use.actorId,
          action: "host.lost",
          outcome: "failed",
          detail: { host: use.host, shared: use.memberId === null },
        }),
      ]);
      throw new Refusal("host_relink");
    }
    // Le message ne contient aucun accès : seulement l'étape et le statut renvoyé par l'hébergeur.
    console.error("host_renew_failed", error instanceof Error ? error.message : "unknown");
    await db.prepare(`UPDATE host_accounts SET renewing_until = 0 ${mine}`).bind(row.id, row.token).run();
    throw new Refusal("host_down");
  }
}
