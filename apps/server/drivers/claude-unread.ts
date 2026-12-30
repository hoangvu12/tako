/** Messages sent into a running turn, by the uuid Claude echoes when a model call takes one in (--replay-user-messages,
 * 2.1.282; an older CLI echoes nothing), with what queues each for the next turn. */
export type ClaudeUnread = Map<string, (() => void) | undefined>;

interface Steered { pendingSteers: ClaudeUnread; unansweredSteers: ClaudeUnread }
interface Reader { sawInit: boolean; echoesWhatItRead: boolean }
interface LogicalTurn { unread?: ClaudeUnread }
interface Frame { type?: unknown; isReplay?: unknown; uuid?: unknown; parent_tool_use_id?: unknown; is_error?: unknown; error?: unknown; message?: { content?: unknown } }

export const holdsUnread = (turn: Steered, session: Reader): boolean =>
  turn.pendingSteers.size > 0 && (!session.sawInit || session.echoesWhatItRead);

const onlyThought = (frame: Frame): boolean => Array.isArray(frame.message?.content)
  && frame.message.content.every((part: { type?: unknown }) => part.type === "thinking" || part.type === "redacted_thinking");

export function trackRead(turn: Steered | null, session: Reader, frame: Frame | null): boolean {
  if (frame?.type === "user" && frame.isReplay === true) {
    session.echoesWhatItRead = true;
    if (typeof frame.uuid !== "string" || !turn?.pendingSteers.has(frame.uuid)) return false;
    turn.unansweredSteers.set(frame.uuid, turn.pendingSteers.get(frame.uuid));
    return turn.pendingSteers.delete(frame.uuid);
  }
  if ((frame?.type === "result" && frame.is_error !== true) || (frame?.type === "assistant" && !frame.parent_tool_use_id && !frame.error && !onlyThought(frame))) turn?.unansweredSteers.clear();
  return false;
}

export function keepUnread(logical: LogicalTurn | undefined, turn: Steered | null, session: Reader): void {
  if (!logical || !turn) return;
  logical.unread = new Map([...logical.unread ?? [], ...turn.unansweredSteers, ...holdsUnread(turn, session) ? turn.pendingSteers : []]);
}

export function queueUnread(logical: LogicalTurn | undefined, failed: Steered | null, session: Reader): void {
  keepUnread(logical, failed, session);
  for (const queue of logical?.unread?.values() ?? []) queue?.();
  delete logical?.unread;
}
