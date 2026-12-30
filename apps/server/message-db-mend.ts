import type { DatabaseSync } from "node:sqlite";

interface Link { place: number; at: number; id: string; isLinked: 0 | 1; parentId: string | null }

const LOST_PARENT = "json_extract(m.json, '$.parentId') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages p WHERE p.thread_id = m.thread_id AND p.id = json_extract(m.json, '$.parentId'))";
const LOST_LEAF = "s.active_leaf_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages p WHERE p.thread_id = s.thread_id AND p.id = s.active_leaf_id)";

export function closeHolesInChats(damaged: DatabaseSync, rescued: DatabaseSync): void {
  const placeInDamaged = (threadId: string, id: string): number | undefined => {
    try { return (damaged.prepare("SELECT rowid AS place FROM messages WHERE thread_id = ? AND id = ?").get(threadId, id) as Pick<Link, "place"> | undefined)?.place; } catch { return undefined; }
  };
  const linksOf = rescued.prepare("SELECT rowid AS place, at, id, json_type(json, '$.parentId') IS NOT NULL AS isLinked, json_extract(json, '$.parentId') AS parentId FROM messages WHERE thread_id = ? ORDER BY rowid");
  const link = rescued.prepare("UPDATE messages SET json = json_set(json, '$.parentId', ?) WHERE thread_id = ? AND id = ?");
  const orphaned = rescued.prepare(`SELECT DISTINCT thread_id AS threadId FROM messages m WHERE ${LOST_PARENT}`).all() as Array<{ threadId: string }>;
  for (const { threadId } of orphaned) {
    const links = linksOf.all(threadId) as unknown as Link[];
    const indexOf = new Map(links.map(({ id }, index) => [id, index]));
    const above = (index: number): number | undefined => {
      const { isLinked, parentId } = links[index]!;
      if (!isLinked) return index - 1;
      return parentId === null ? undefined : indexOf.get(parentId);
    };
    const hangsBelow = (index: number, top: number): boolean => {
      const seen = new Set<number>();
      for (let at: number | undefined = index; at !== undefined && at >= 0 && !seen.has(at); at = above(at)) {
        if (at === top) return true;
        seen.add(at);
      }
      return false;
    };
    links.forEach((orphan, index) => {
      if (orphan.parentId === null || indexOf.has(orphan.parentId)) return;
      const hole = Math.min(placeInDamaged(threadId, orphan.parentId) ?? orphan.place, orphan.place);
      let parent = links.findLast((candidate, at) => candidate.place < hole && !hangsBelow(at, index));
      for (let next = parent; next; next = links.findLast(({ parentId, at }) => parentId === parent!.id && at < orphan.at)) parent = next;
      orphan.parentId = parent?.id ?? null;
      link.run(orphan.parentId, threadId, orphan.id);
    });
  }
  const leafless = rescued.prepare(`SELECT thread_id AS threadId, active_leaf_id AS leaf FROM thread_state s WHERE ${LOST_LEAF}`).all() as Array<{ threadId: string; leaf: string }>;
  const newestBefore = rescued.prepare("SELECT id FROM messages WHERE thread_id = ? AND rowid < ? ORDER BY rowid DESC LIMIT 1");
  const setLeaf = rescued.prepare("UPDATE thread_state SET active_leaf_id = ? WHERE thread_id = ?");
  for (const { threadId, leaf } of leafless) {
    const newest = newestBefore.get(threadId, placeInDamaged(threadId, leaf) ?? Number.MAX_SAFE_INTEGER) as Pick<Link, "id"> | undefined;
    setLeaf.run(newest?.id ?? null, threadId);
  }
}
