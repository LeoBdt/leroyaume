/** État du site, lu par la supervision et par l'interface. */
export interface Health {
  ok: boolean;
  environment: string;
  /** Identifiant de la version du site qui répond. */
  version: string;
  /** Nombre de migrations appliquées à la base, ou `null` si la base ne répond pas. */
  migrations: number | null;
}

export async function readHealth(db: D1Database, environment: string, version: string): Promise<Health> {
  try {
    const row = await db.prepare("SELECT count(*) AS n FROM d1_migrations").first<{ n: number }>();
    return { ok: true, environment, version, migrations: row?.n ?? 0 };
  } catch {
    // L'erreur n'est pas renvoyée : elle peut contenir des détails internes.
    return { ok: false, environment, version, migrations: null };
  }
}
