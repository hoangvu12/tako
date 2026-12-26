import { recallMessages, type RecallHit, type RecallRange } from "./message-db.ts";

export function searchOwnMessages(query: string, threadIds: readonly string[], limit = 12, range?: RecallRange): RecallHit[] {
  const every = recallMessages(query, threadIds, limit, range);
  return every.length ? every : recallMessages(query, threadIds, limit, range, "any");
}
