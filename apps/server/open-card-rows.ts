import type { DatabaseSync } from "node:sqlite";

/** The rows the Today page reads, and among them the failed tool calls. JSON.stringify escapes every quote inside a
 * string value, so a stored row holds the bare text "ok":false only as a real key. */
export const WORK_KINDS = "kind IN ('activity', 'digest', 'options')";

export interface OpenCardRow { threadId: string; id: string; at: number; card: string | null; fromBotId: string | null }

export function openCardRowsIn(database: DatabaseSync): OpenCardRow[] {
  return database.prepare(
    `SELECT thread_id AS threadId, id, at, json_extract(json, '$.card') AS card, json_extract(json, '$.from.botId') AS fromBotId FROM messages INDEXED BY messages_work_at WHERE ${WORK_KINDS} AND kind = 'options' ` +
    "AND json_extract(json, '$.card.requestId') IS NOT NULL AND json_extract(json, '$.card.answered') IS NULL AND coalesce(json_extract(json, '$.card.dismissed'), 0) = 0 " +
    "AND coalesce(json_extract(json, '$.card.expired'), 0) = 0 AND json_extract(json, '$.helperIntro') IS NULL AND json_extract(json, '$.inbox') IS NULL ORDER BY at",
  ).all() as unknown as OpenCardRow[];
}
