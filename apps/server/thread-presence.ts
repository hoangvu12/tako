const SEEN_MAX = 2_000;
const sightings = new Map<string, number>();
const seenListeners = new Set<(threadId: string) => void>();

export const personAsks = new (class extends Map<string, number> {
  override set(threadId: string, at: number): this {
    sight(threadId, at);
    return super.set(threadId, at);
  }
})();

function sight(threadId: string, at: number): void {
  sightings.delete(threadId);
  sightings.set(threadId, at);
  if (sightings.size > SEEN_MAX) sightings.delete(sightings.keys().next().value!);
}

export function sawThread(threadId: string, at: number = Date.now()): void {
  sight(threadId, at);
  for (const listener of seenListeners) {
    try { listener(threadId); } catch (error) { console.warn(`thread presence: ${(error as Error).message}`); }
  }
}

export function onThreadSeen(listener: (threadId: string) => void): () => void {
  seenListeners.add(listener);
  return () => seenListeners.delete(listener);
}

export function seenWithin(threadId: string, ms: number, now: number = Date.now()): boolean {
  return now - (sightings.get(threadId) ?? -Infinity) <= ms;
}

export function forgetPresence(): void {
  sightings.clear();
  personAsks.clear();
}
