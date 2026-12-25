const seenListeners = new Set<(threadId: string) => void>();

export const personAsks = new Map<string, number>();

export function sawThread(threadId: string): void {
  for (const listener of seenListeners) {
    try { listener(threadId); } catch (error) { console.warn(`thread presence: ${(error as Error).message}`); }
  }
}

export function onThreadSeen(listener: (threadId: string) => void): () => void {
  seenListeners.add(listener);
  return () => seenListeners.delete(listener);
}
