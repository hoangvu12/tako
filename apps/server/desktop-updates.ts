export function vpsDesktopOutdated(status: {
  configured?: boolean; daemonUp?: boolean; container?: string; managed?: boolean; imageMatches?: boolean;
} | null | undefined): boolean {
  return Boolean(status?.configured && status.daemonUp && status.container !== "missing" && status.managed && !status.imageMatches);
}

export function vpsDesktopSelfUpdates(status: { daemonUp?: boolean; outdated?: boolean } | null | undefined): boolean {
  return Boolean(status?.daemonUp && status.outdated);
}

export const VPS_OUTDATED_HINT =
  "Its computer is on an older version that can't update by itself: the person can tap update on this bot's computer screen.";

export const VPS_UPDATE_RETRY_MS = 30 * 60_000;

export type VpsUpdateDecision = "update" | "busy" | "retry-later" | "none";

export function vpsUpdateDecision(input: {
  status: { daemonUp?: boolean; outdated?: boolean; updating?: boolean } | null | undefined;
  inUse: boolean;
  failedAt?: number;
  now: number;
}): VpsUpdateDecision {
  if (!vpsDesktopSelfUpdates(input.status) || input.status?.updating) return "none";
  if (input.inUse) return "busy";
  if (input.failedAt !== undefined && input.now - input.failedAt < VPS_UPDATE_RETRY_MS) return "retry-later";
  return "update";
}

export interface VpsUpdateTarget { ownerId: string; label: string }

export function createVpsDesktopUpdater<T extends VpsUpdateTarget>(deps: {
  targets(): T[];
  status(target: T): Promise<{ daemonUp?: boolean; outdated?: boolean; updating?: boolean } | null>;
  inUse(target: T): boolean;
  update(target: T): Promise<unknown>;
  now?(): number;
  log?(message: string): void;
}) {
  const now = deps.now ?? Date.now;
  const failures = new Map<string, number>();
  let running: Promise<void> | null = null;

  async function pass(): Promise<void> {
    for (const target of deps.targets()) {
      const status = await deps.status(target).catch(() => null);
      const decision = vpsUpdateDecision({ status, inUse: deps.inUse(target), failedAt: failures.get(target.ownerId), now: now() });
      if (decision === "none" && status) failures.delete(target.ownerId);
      if (decision !== "update") continue;
      try {
        await deps.update(target);
        failures.delete(target.ownerId);
        deps.log?.(`computer update: ${target.label} is on the new version`);
      } catch (error) {
        failures.set(target.ownerId, now());
        deps.log?.(`computer update: ${target.label} could not update yet, the old one is kept: ${(error instanceof Error ? error.message : String(error)).slice(0, 300)}`);
      }
    }
  }

  return {
    sweep(): Promise<void> {
      running ??= pass().finally(() => { running = null; });
      return running;
    },
    failedAt: (ownerId: string) => failures.get(ownerId),
  };
}
