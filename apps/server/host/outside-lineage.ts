// Security invariant: a run, a hand-off or a turn ends, but the words that came in from outside stay in the conversation,
// so it stays marked, with everything it starts, retries, wakes or queues.
import { outsideDriven } from "../cloud-sharing.ts";
import type { RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";

export const OUTSIDE_STAYS_HERE = "This work came in from outside, so it stays in this conversation and can't reach that one. Finish it here and say plainly what a person would need to do.";

export interface OutsideLineageDeps {
  store: Pick<Store, "botByThread" | "taskByThread" | "patchTask" | "messagesFor">;
  activeRun(threadId: string): RoutineRun | null;
}

export function createOutsideLineage(deps: OutsideLineageDeps) {
  const { store } = deps;

  const marked = (threadId: string): boolean => {
    const bot = store.botByThread(threadId);
    return Boolean(bot && store.taskByThread(bot.id, threadId)?.outside);
  };
  const mark = (threadId: string): void => {
    const bot = store.botByThread(threadId);
    if (bot && !store.taskByThread(bot.id, threadId)?.outside) store.patchTask(bot.id, threadId, { outside: true });
  };

  const outsideDrivenThread = (threadId: string): boolean => outsideDriven(threadId, {
    marked,
    webhookRun: (id) => deps.activeRun(id)?.triggerSource === "webhook",
    webhookPosted: (id) => store.messagesFor(id).some((line) => line.webhookPost),
  });

  const carry = (fromThreadId: string, toThreadId: string): void => {
    if (outsideDrivenThread(fromThreadId)) mark(toThreadId);
  };

  function settle(runs: readonly RoutineRun[]): void {
    for (const run of runs) {
      if (run.triggerSource !== "webhook" || !run.threadId) continue;
      if (run.eventSource !== "wait" && run.eventSource !== "routine") mark(run.threadId);
    }
  }

  return { mark, carry, settle, outsideDrivenThread };
}
