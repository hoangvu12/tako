interface ThreadOwner {
  id: string;
  threadId: string;
  tasks?: Array<{ threadId: string }>;
}

const ownsThread = (owner: ThreadOwner, threadId: string) => owner.threadId === threadId || (owner.tasks ?? []).some((task) => task.threadId === threadId);

/** The ids on a card are written by a bot: act only on a bot the viewer has, and never on a thread that is another's. */
export function resolvedThreadTarget(
  target: { botId: string; threadId: string } | undefined,
  state: { bots: ThreadOwner[] },
): { botId: string; threadId: string } | undefined {
  if (!target) return undefined;
  if (!state.bots.some((bot) => bot.id === target.botId)) return undefined;
  const owners = state.bots.filter((bot) => ownsThread(bot, target.threadId));
  return owners.every((owner) => owner.id === target.botId) ? { botId: target.botId, threadId: target.threadId } : undefined;
}

export function existingThreadTarget(
  target: { botId: string; threadId: string } | null,
  state: { bots: ThreadOwner[] },
): { botId: string; threadId: string } | undefined {
  const resolved = resolvedThreadTarget(target ?? undefined, state);
  return resolved && state.bots.some((bot) => ownsThread(bot, resolved.threadId)) ? resolved : undefined;
}
