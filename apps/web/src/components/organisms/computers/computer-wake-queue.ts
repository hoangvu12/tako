const STALE_MS = 15_000;
const RENDER_RERUN_GRACE_MS = 2_000;
const queued = new Map<string, number>();
const taken = new Map<string, number>();

export function queueComputerWake(botId: string, now = Date.now()): void {
  queued.set(botId, now);
  taken.delete(botId);
}

export function takeQueuedComputerWake(botId: string, now = Date.now()): boolean {
  const at = queued.get(botId);
  queued.delete(botId);
  if (at !== undefined && now - at < STALE_MS) {
    taken.set(botId, now);
    return true;
  }
  const takenAt = taken.get(botId);
  return takenAt !== undefined && now - takenAt < RENDER_RERUN_GRACE_MS;
}
