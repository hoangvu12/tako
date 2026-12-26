let reader: ((threadId: string) => void) | null = null;

export function prefetchChat(threadId: string): void {
  reader?.(threadId);
}

export function servePrefetch(read: (threadId: string) => void): () => void {
  reader = read;
  return () => { if (reader === read) reader = null; };
}
