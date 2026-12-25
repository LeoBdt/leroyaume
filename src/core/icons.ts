import type { Member } from "./members";
import { ICON_SIZE } from "./project-rules";
import { apply, demand, load } from "./projects";
import { Refusal } from "./refusal";

/** Icônes des projets : celles qu'on trouve dans un dépôt, et celle que le projet garde. */

/** Du nom le plus parlant au plus petit format. */
const NAMES = ["logo", "icon", "apple-touch-icon", "favicon"];
const TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  ico: "image/x-icon",
};
const SKIPPED = /(^|\/)(node_modules|vendor|tests?|examples?|fixtures|templates?)\//i;
const MAX_CANDIDATES = 3;
export const MAX_CANDIDATE_BYTES = 200_000;
export const MAX_ICON_BYTES = 150_000;

function read(path: string): { rank: number; type: string } | null {
  const [, name = "", extension = ""] =
    path.match(/^(?:[\w@.-]+\/){0,7}([a-z-]+?)(?:[-_.]?\d+(?:x\d+)?)?\.(svg|png|webp|ico)$/i) ?? [];
  const rank = NAMES.indexOf(name.toLowerCase());
  const type = TYPES[extension.toLowerCase()];
  return rank < 0 || !type || path.includes("..") || SKIPPED.test(path) ? null : { rank, type };
}

/** Le type d'une image de dépôt, ou `null` si ce n'est pas le nom d'une icône. */
export const iconType = (path: string): string | null => read(path)?.type ?? null;

/** Les fichiers qui ressemblent à l'icône du projet, le plus probable d'abord. */
export function iconsIn(sizes: ReadonlyMap<string, number>): string[] {
  const depth = (path: string) => path.split("/").length;
  return [...sizes]
    .flatMap(([path, size]) => {
      const found = read(path);
      return found && size > 0 && size <= MAX_CANDIDATE_BYTES ? [{ path, size, rank: found.rank }] : [];
    })
    .sort((a, b) => a.rank - b.rank || depth(a.path) - depth(b.path) || b.size - a.size)
    .slice(0, MAX_CANDIDATES)
    .map(({ path }) => path);
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Seul un PNG à la taille exacte passe : ni SVG, qui peut contenir du code, ni image démesurée. */
export function parseIcon(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const valid =
    bytes.length > 45 &&
    bytes.length <= MAX_ICON_BYTES &&
    PNG.every((byte, index) => bytes[index] === byte) &&
    view.getUint32(12) === 0x49484452 &&
    view.getUint32(16) === ICON_SIZE &&
    view.getUint32(20) === ICON_SIZE;
  if (!valid) throw new Refusal("invalid");
  return bytes;
}

export async function setIcon(db: D1Database, actor: Member, id: string, image: Uint8Array): Promise<void> {
  const current = await load(db, actor, id);
  const entry = { action: "project.icon.set" };
  await demand(db, current.project.access.edit, actor, id, entry);
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db
      .prepare(
        `INSERT INTO project_icons (project_id, version, image) SELECT ?, ?, ? WHERE ${applied}
         ON CONFLICT (project_id) DO UPDATE SET version = excluded.version, image = excluded.image`,
      )
      .bind(id, guard.revision.slice(0, 8), image, id, guard.revision),
  ]);
}

/** Revient aux initiales. */
export async function removeIcon(db: D1Database, actor: Member, id: string): Promise<void> {
  const current = await load(db, actor, id);
  const entry = { action: "project.icon.remove" };
  await demand(db, current.project.access.edit, actor, id, entry);
  await apply(db, actor, current, entry, {}, (guard, applied) => [
    db.prepare(`DELETE FROM project_icons WHERE project_id = ? AND ${applied}`).bind(id, id, guard.revision),
  ]);
}

export async function readIcon(db: D1Database, viewer: Member, id: string): Promise<Uint8Array<ArrayBuffer>> {
  await load(db, viewer, id);
  const row = await db
    .prepare("SELECT image FROM project_icons WHERE project_id = ?")
    .bind(id)
    .first<{ image: number[] }>();
  if (!row) throw new Refusal("not_found");
  return new Uint8Array(row.image);
}
