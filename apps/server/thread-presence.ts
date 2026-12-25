// The conversations a person opens or reads, and when they last asked something in each.
const seenListeners = new Set<(threadId: string) => void>();

/** The last time a person asked something in a thread, from any channel; a turn nobody asked for clears it. */
export const personAsks = new Map<string, number>();

/** A person opened or read this thread in the app. An ask is not told: it starts a turn of its own. */
export function sawThread(threadId: string): void {
  for (const listener of seenListeners) {
    try { listener(threadId); } catch (error) { console.warn(`thread presence: ${(error as Error).message}`); }
  }
}

/** Hears every thread a person opens or reads; returns the unsubscribe. */
export function onThreadSeen(listener: (threadId: string) => void): () => void {
  seenListeners.add(listener);
  return () => seenListeners.delete(listener);
}
