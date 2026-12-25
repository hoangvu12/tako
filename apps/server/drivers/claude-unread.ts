/** Messages sent into a running turn, by the uuid Claude echoes when a model call takes one in (--replay-user-messages,
 * 2.1.282; an older CLI echoes nothing), with what queues each for the next turn. */
export type ClaudeUnread = Map<string, (() => void) | undefined>;

interface Steered { pendingSteers: ClaudeUnread; unansweredSteers: ClaudeUnread }
interface Reader { sawInit: boolean; echoesWhatItRead: boolean }
interface LogicalTurn { unread?: ClaudeUnread }
interface Frame { type?: unknown; isReplay?: unknown; uuid?: unknown; parent_tool_use_id?: unknown }

export const holdsUnread = (turn: Steered, session: Reader): boolean =>
  turn.pendingSteers.size > 0 && (!session.sawInit || session.echoesWhatItRead);

export function trackRead(turn: Steered | null, session: Reader, frame: Frame | null): void {
  if (frame?.type === "user" && frame.isReplay === true) {
    session.echoesWhatItRead = true;
    if (typeof frame.uuid !== "string" || !turn?.pendingSteers.has(frame.uuid)) return;
    turn.unansweredSteers.set(frame.uuid, turn.pendingSteers.get(frame.uuid));
    turn.pendingSteers.delete(frame.uuid);
  } else if (frame?.type === "result" || (frame?.type === "assistant" && !frame.parent_tool_use_id)) turn?.unansweredSteers.clear();
}

export function keepUnread(logical: LogicalTurn | undefined, turn: Steered | null, session: Reader): void {
  if (!logical || !turn) return;
  logical.unread = new Map([...logical.unread ?? [], ...turn.unansweredSteers, ...holdsUnread(turn, session) ? turn.pendingSteers : []]);
}

export function queueUnread(logical: LogicalTurn | undefined): void {
  for (const queue of logical?.unread?.values() ?? []) queue?.();
  delete logical?.unread;
}
