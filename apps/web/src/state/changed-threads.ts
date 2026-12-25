export function mergeChangedThreads<T extends { threadId: string }>(held: readonly T[] | undefined, changed: readonly T[], threadIds: readonly string[]): T[] | undefined {
  const known = new Map([...held ?? [], ...changed].map((thread) => [thread.threadId, thread]));
  const threads = threadIds.flatMap((id) => known.get(id) ?? []);
  return threads.length === threadIds.length ? threads : undefined;
}
