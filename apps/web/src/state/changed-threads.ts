/** All of a bot's threads after a frame that carried only the changed ones, in the frame's order; undefined when this page
 * lacks one of the others. */
export function withChangedThreads<T extends { threadId: string }>(held: readonly T[] | undefined, changed: readonly T[], threadIds: readonly string[]): T[] | undefined {
  const known = new Map([...held ?? [], ...changed].map((thread) => [thread.threadId, thread]));
  const threads = threadIds.flatMap((id) => known.get(id) ?? []);
  return threads.length === threadIds.length ? threads : undefined;
}
