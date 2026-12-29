import type { DatabaseSync } from "node:sqlite";

interface Link { id: string; isLinked: 0 | 1; parentId: string | null }
interface Walked { leaf: string | null; end: string | undefined; newest: number; rows: number; shown: Set<string> }

const LINKS = "SELECT id, json_type(json, '$.parentId') IS NOT NULL AS isLinked, json_extract(json, '$.parentId') AS parentId FROM messages WHERE thread_id = ? AND rowid > ? ORDER BY rowid";

export class ShownMessages {
  private readonly walked = new Map<string, Walked>();

  of(db: DatabaseSync, threadId: string): ReadonlySet<string> {
    const { rows, newest } = db.prepare("SELECT COUNT(*) AS rows, COALESCE(MAX(rowid), 0) AS newest FROM messages WHERE thread_id = ?").get(threadId) as Pick<Walked, "rows" | "newest">;
    const leaf = (db.prepare("SELECT active_leaf_id AS leaf FROM thread_state WHERE thread_id = ?").get(threadId) as Pick<Walked, "leaf"> | undefined)?.leaf ?? null;
    const before = this.walked.get(threadId);
    if (before && before.rows === rows && before.newest === newest && before.leaf === leaf) return before.shown;
    if (before && rows > before.rows) {
      const added = db.prepare(LINKS).all(threadId, before.newest) as unknown as Link[];
      const onlyGrew = added.length === rows - before.rows && added.every(({ isLinked, parentId }, index) => isLinked && parentId === (index ? added[index - 1]!.id : before.end));
      const end = added.at(-1)?.id;
      if (onlyGrew && (leaf === null || leaf === end)) {
        for (const { id } of added) before.shown.add(id);
        Object.assign(before, { leaf, end, newest, rows });
        return before.shown;
      }
    }
    const links = db.prepare(LINKS).all(threadId, 0) as unknown as Link[];
    const indexOf = new Map(links.map(({ id }, index) => [id, index]));
    const shown = new Set<string>();
    let at = leaf === null ? links.length - 1 : indexOf.get(leaf);
    const end = at === undefined ? undefined : links[at]?.id;
    while (at !== undefined && at >= 0) {
      const { id, isLinked, parentId } = links[at]!;
      if (shown.has(id)) break;
      shown.add(id);
      at = !isLinked ? at - 1 : parentId === null ? undefined : indexOf.get(parentId);
    }
    this.walked.set(threadId, { leaf, end, newest, rows, shown });
    return shown;
  }
}
