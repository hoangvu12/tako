import { cleanupStaleAttachmentPartials } from "../attachments.ts";
import { pruneRetiredFacts } from "../memory-facts.ts";
import type { BotRecord } from "../store.ts";
import { trimThreadLogs } from "../thread-log-rotation.ts";
import { sweepThreadEventLogs } from "../thread-retention.ts";

export const DAILY_SWEEP_MS = 24 * 60 * 60 * 1000;
export const RETIRED_FACTS_KEEP_MS = 180 * 24 * 60 * 60_000;

export interface StartUpkeepDeps {
  bots: () => ReadonlyArray<Pick<BotRecord, "id" | "tasks">>;
  retentionDays: () => number | null;
  maxLogBytes: () => number | null;
  busy: (botId: string, threadId: string) => boolean;
  openDirectHandoff: (threadId: string) => boolean;
  cleanupPartials?: () => number;
  sweepLogs?: typeof sweepThreadEventLogs;
}

const reason = (error: unknown) => error instanceof Error ? error.message : String(error);

function pruneForgottenFacts(): void {
  try {
    pruneRetiredFacts(RETIRED_FACTS_KEEP_MS);
  } catch (error) {
    console.warn(`memory: could not prune forgotten facts: ${reason(error)}`);
  }
}

export function startUpkeep(deps: StartUpkeepDeps): void {
  const sweepLogsNow = () => {
    const retentionDays = deps.retentionDays();
    if (retentionDays === null) return;
    const candidates = deps.bots().flatMap((bot) => (bot.tasks ?? []).map((task) => ({
      threadId: task.threadId,
      closedAt: task.closedBy?.at ?? null,
      archivedAt: task.archivedAt ?? null,
      unread: task.unread === true,
      busy: deps.busy(bot.id, task.threadId),
      openDirectHandoff: deps.openDirectHandoff(task.threadId),
    })));
    const swept = (deps.sweepLogs ?? sweepThreadEventLogs)(candidates, retentionDays);
    if (swept > 0) console.log(`[retention] removed event logs for ${swept} idle thread(s) past ${retentionDays} day(s)`);
  };
  const trimLogsNow = async () => {
    const maxBytes = deps.maxLogBytes();
    if (maxBytes === null) return;
    const threads = deps.bots().flatMap((bot) => (bot.tasks ?? []).map(({ threadId }) => ({ threadId, busy: () => deps.busy(bot.id, threadId) })));
    const trimmed = await trimThreadLogs(threads, maxBytes);
    if (trimmed > 0) console.log(`[retention] trimmed ${trimmed} thread log(s) over ${maxBytes} bytes to their newest part`);
  };
  setImmediate(() => {
    try {
      const reclaimed = (deps.cleanupPartials ?? cleanupStaleAttachmentPartials)();
      if (reclaimed > 0) console.log(`reclaimed ${reclaimed} abandoned upload partial(s)`);
    } catch (error) {
      console.warn(`attachments: startup partial cleanup failed: ${reason(error)}`);
    }
    try {
      sweepLogsNow();
    } catch (error) {
      console.warn(`thread event log retention sweep failed: ${reason(error)}`);
    }
    pruneForgottenFacts();
    void trimLogsNow();
  });
  setInterval(() => {
    pruneForgottenFacts();
    sweepLogsNow();
    void trimLogsNow();
  }, DAILY_SWEEP_MS).unref();
}
