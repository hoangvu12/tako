import { setImmediate as nextTurn } from "node:timers/promises";
import type { DatabaseSync } from "node:sqlite";
import type { Message } from "./store.ts";

const CANDIDATES = "instr(json, 'attached-image') > 0 OR instr(json, '/api/attachments/') > 0 OR instr(json, '\"kind\":\"image\"') > 0 OR (kind = 'screen' AND instr(json, '\"png\"') > 0)";

function nextCandidateOrPause(db: DatabaseSync, afterRowid: number, pauseAt: number) {
  const rows = db.prepare(`SELECT rowid, thread_id, CASE WHEN json_extract(json, '$.media') IS NULL AND (${CANDIDATES}) THEN json END FROM messages WHERE rowid > ? ORDER BY rowid`);
  rows.setReturnArrays(true);
  for (const [rowid, threadId, json] of rows.iterate(afterRowid) as Iterable<[number, string, string | null]>) {
    if (json !== null) return { rowid, candidate: { threadId, message: JSON.parse(json) as Message } };
    if (performance.now() >= pauseAt) return { rowid, candidate: null };
  }
}

export async function visitMissingMediaRows(db: () => DatabaseSync, maxBlockMs: number, visit: (threadId: string, message: Message) => void): Promise<void> {
  let pauseAt = performance.now() + maxBlockMs;
  for (let found = nextCandidateOrPause(db(), 0, pauseAt); found; found = nextCandidateOrPause(db(), found.rowid, pauseAt)) {
    if (found.candidate) visit(found.candidate.threadId, found.candidate.message);
    if (performance.now() < pauseAt) continue;
    await nextTurn();
    pauseAt = performance.now() + maxBlockMs;
  }
}

/** Writes only `media`, so a concurrent edit to the rest of the row is never overwritten. */
export function setMediaRow(db: DatabaseSync, threadId: string, messageId: string, media: NonNullable<Message["media"]>): void {
  db.prepare("UPDATE messages SET json = json_set(json, '$.media', json(?)) WHERE thread_id = ? AND id = ?").run(JSON.stringify(media), threadId, messageId);
}
