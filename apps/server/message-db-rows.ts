import type { DatabaseSync, StatementSync } from "node:sqlite";
import { isAutoApprovalChip } from "../../packages/shared/auto-approval.ts";
import { personWait } from "../../packages/shared/person-wait.ts";
import type { Message } from "./store.ts";

export interface ThreadRows {
  messages: Message[];
  activeLeafId: string | null;
}

export interface ThreadTailRows extends ThreadRows {
  hasMore?: boolean;
}

export const rowToMessage = (row: { json: string }): Message => JSON.parse(row.json) as Message;

/** A stored row's JSON, or null (logged) when it is unreadable: rows read at every boot must never stop the server starting. */
export function readableJson<T>(raw: string, what: string): T | null {
  try { return JSON.parse(raw) as T; } catch {
    console.warn(`[messages] skipped unreadable ${what}`);
    return null;
  }
}

/** The `limit` rows stored before `beforeId`, oldest first, or null when the thread holds no such row. */
export function threadRowsBefore(database: DatabaseSync, threadId: string, beforeId: string, limit: number): Required<ThreadTailRows> | null {
  const at = database.prepare("SELECT rowid FROM messages WHERE thread_id = ? AND id = ?").get(threadId, beforeId) as { rowid: number } | undefined;
  if (!at) return null;
  const rows = database.prepare("SELECT json FROM messages WHERE thread_id = ? AND rowid < ? ORDER BY rowid DESC LIMIT ?").all(threadId, at.rowid, limit + 1) as Array<{ json: string }>;
  const hasMore = rows.length > limit;
  if (hasMore) rows.length = limit;
  rows.reverse();
  const state = database.prepare("SELECT active_leaf_id FROM thread_state WHERE thread_id = ?").get(threadId) as { active_leaf_id: string | null } | undefined;
  const newest = state?.active_leaf_id ? undefined : database.prepare("SELECT id FROM messages WHERE thread_id = ? ORDER BY rowid DESC LIMIT 1").get(threadId) as { id: string } | undefined;
  return { messages: rows.map(rowToMessage), activeLeafId: state?.active_leaf_id || (newest?.id ?? null), hasMore };
}

const FIRST_ROWS = 12;
const UNSEEN_KINDS: ReadonlySet<string> = new Set(["screen", "digest", "compaction", "call"]);
const RECENT_SQL = `SELECT rowid AS ord, id, role, kind, json_type(json, '$.parentId') IS NULL AS unlinked, json_extract(json, '$.parentId') AS parentId
  FROM messages WHERE thread_id = ? ORDER BY rowid DESC LIMIT ?`;
const RECENT_CARDS_SQL = `SELECT json FROM messages WHERE rowid IN (SELECT rowid FROM messages WHERE thread_id = ? ORDER BY rowid DESC LIMIT ?)
  AND kind IN ('options', 'secret', 'signin', 'connector')`;

interface RecentRow { ord: number; id: string; role: string; kind: string; unlinked: 0 | 1; parentId: string | null }
interface PreviewReads { recent: StatementSync; cards: StatementSync; leaf: StatementSync; row: StatementSync }

const previewReads = new WeakMap<DatabaseSync, PreviewReads>();
function previewReadsOf(database: DatabaseSync): PreviewReads {
  let reads = previewReads.get(database);
  if (!reads) previewReads.set(database, reads = {
    recent: database.prepare(RECENT_SQL),
    cards: database.prepare(RECENT_CARDS_SQL),
    leaf: database.prepare("SELECT active_leaf_id AS id FROM thread_state WHERE thread_id = ?"),
    row: database.prepare("SELECT json FROM messages WHERE rowid = ?"),
  });
  return reads;
}

function branchIn(rows: readonly RecentRow[], leafId: string | null): RecentRow[] | null {
  const indexOf = new Map(rows.map((row, index) => [row.id, index]));
  let index = leafId === null ? 0 : indexOf.get(leafId);
  if (index === undefined) return null;
  const branch: RecentRow[] = [];
  while (index !== undefined && branch.length < rows.length) {
    const row: RecentRow | undefined = rows[index];
    if (!row) break;
    branch.push(row);
    index = row.unlinked ? index + 1 : row.parentId === null ? undefined : indexOf.get(row.parentId);
  }
  return branch;
}

export function threadPreviewRows(database: DatabaseSync, threadId: string, limit: number): Message[] {
  const count = Math.max(0, Math.min(200, Math.floor(limit)));
  if (!count) return [];
  const reads = previewReadsOf(database);
  const messageOf = (row: RecentRow) => rowToMessage(reads.row.get(row.ord) as { json: string });
  const waiting = new Set((reads.cards.all(threadId, count) as Array<{ json: string }>).map(rowToMessage).filter(personWait).map((card) => card.id));
  const leafId = (reads.leaf.get(threadId) as { id: string | null } | undefined)?.id ?? null;
  const seenAsNewest = (row: RecentRow) => {
    if (UNSEEN_KINDS.has(row.kind)) return false;
    if (row.kind !== "activity") return true;
    const message = messageOf(row);
    return message.forModel !== true && !isAutoApprovalChip(message.tool?.name);
  };
  const previewIn = (rows: readonly RecentRow[], whole: boolean): Message[] | null => {
    const branch = branchIn(rows, leafId) ?? (whole ? rows : []);
    const person = branch.findIndex((row) => row.role === "user");
    const card = branch.findIndex((row) => waiting.has(row.id));
    if (!whole && (person < 0 || (waiting.size > 0 && card < 0))) return null;
    const newest = branch.findIndex(seenAsNewest);
    if (!whole && newest < 0) return null;
    const quote = branch.slice(0, person < 0 ? undefined : person).findIndex((row) => row.kind !== "activity" && !UNSEEN_KINDS.has(row.kind));
    return [...new Set([person, card, quote, newest])].filter((index) => index >= 0).sort((a, b) => b - a).map((index) => messageOf(branch[index]!));
  };
  const first = reads.recent.all(threadId, Math.min(FIRST_ROWS, count)) as unknown as RecentRow[];
  return previewIn(first, count <= FIRST_ROWS || first.length < FIRST_ROWS)
    ?? previewIn(reads.recent.all(threadId, count) as unknown as RecentRow[], true)!;
}
