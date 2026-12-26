const internalTurnThreads = new Map<string, { personFacing: boolean }>();

export function markInternalTurn(threadId: string, personFacing = false): void {
  internalTurnThreads.set(threadId, { personFacing });
}

export function clearInternalTurn(threadId: string): void {
  internalTurnThreads.delete(threadId);
}

export function isInternalTurn(threadId: string): boolean {
  return internalTurnThreads.has(threadId);
}

export function speaksToPerson(threadId: string): boolean {
  return internalTurnThreads.get(threadId)?.personFacing ?? true;
}
