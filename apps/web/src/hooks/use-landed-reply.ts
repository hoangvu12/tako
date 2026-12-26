import { landedReply } from "@/lib/turn-tail";
import type { Message } from "@/state/store";
import { useReached } from "./use-reached";

const MAX_SEEN = 200;
const seen = new Map<string, { id: string | null; at: number }>();

/** Tests only. */
export function resetLandedReplies(): void {
  seen.clear();
}

export function useLandedReply(scope: string, messages: readonly Message[], backAfterMs: number): { reply: Message | undefined; sinceMs: number | null } {
  const reply = landedReply(messages);
  const now = Date.now();
  let entry = seen.get(scope);
  if (!entry) {
    entry = { id: reply?.id ?? null, at: -Infinity };
    seen.set(scope, entry);
    if (seen.size > MAX_SEEN) seen.delete(seen.keys().next().value!);
  } else if (reply && entry.id !== reply.id) {
    entry.id = reply.id;
    entry.at = now;
  }
  const sinceMs = reply ? now - entry.at : null;
  const due = sinceMs !== null && sinceMs < backAfterMs ? entry.at + backAfterMs : null;
  useReached(due);
  return { reply, sinceMs };
}
