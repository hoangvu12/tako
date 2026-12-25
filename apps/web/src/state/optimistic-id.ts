const OPTIMISTIC = "optimistic-";

export const optimisticMessageId = (sendId: string): string => `${OPTIMISTIC}${sendId}`;

export const isOptimisticId = (id: string): boolean => id.startsWith(OPTIMISTIC);

const SENT_HERE_MS = 10_000;
const sentHere = new Map<string, number>();

export function noteSentHere(threadId: string, at = Date.now()): void {
  sentHere.set(threadId, at);
}

export function sentHereLately(threadId: string, at = Date.now()): boolean {
  const sent = sentHere.get(threadId);
  return sent !== undefined && at - sent < SENT_HERE_MS;
}
