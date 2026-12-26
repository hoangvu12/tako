const OPTIMISTIC = "optimistic-";

export const optimisticMessageId = (sendId: string): string => `${OPTIMISTIC}${sendId}`;

export const isOptimisticId = (id: string): boolean => id.startsWith(OPTIMISTIC);

const SENT_HERE_MS = 10_000;
const sentHere = new Map<string, number>();

export function noteSentHere(threadId: string): void {
  sentHere.set(threadId, Date.now());
}

export function sentHereLately(threadId: string): boolean {
  const sent = sentHere.get(threadId);
  return sent !== undefined && Date.now() - sent < SENT_HERE_MS;
}
