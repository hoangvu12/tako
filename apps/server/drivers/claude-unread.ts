/** Messages sent into a running turn that no model call has taken in yet, by the uuid Claude echoes when one does
 * (--replay-user-messages, 2.1.282; an older CLI echoes nothing), with what queues each for the next turn. */
export type ClaudeUnread = Map<string, (() => void) | undefined>;

export function handBackUnread(
  turn: { pendingSteers: ClaudeUnread; stopRequested?: boolean | "reply-sent" },
  session: { sawInit: boolean; echoesWhatItRead: boolean },
): boolean {
  const unread = [...turn.pendingSteers.values()];
  if (turn.stopRequested === true || !unread.length || (session.sawInit && !session.echoesWhatItRead)) return false;
  for (const queue of unread) queue?.();
  return true;
}
