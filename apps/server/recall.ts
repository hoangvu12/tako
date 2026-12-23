type RecallOwner = { threadId: string; tasks?: readonly { threadId: string }[] };

export function recallThreadIds(bot: RecallOwner): string[] {
  return [...new Set([bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)])];
}
