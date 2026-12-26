// Security invariant: a run, a hand-off or a turn ends, but the words that came in from outside stay in the conversation,
// so it stays marked, with everything it starts, retries, wakes, queues or schedules.
import { outsideDriven } from "../cloud-sharing.ts";
import type { HandoffView } from "../coordinator.ts";
import type { RoutineRun } from "../routines.ts";
import type { Store } from "../store.ts";

export const OUTSIDE_STAYS_HERE = "This work came in from outside, so it stays in this conversation and can't reach that one. Finish it here and say plainly what a person would need to do.";

export const ROUTINE_FROM_BEFORE = "This routine was made before this update. Open it and save it once to run it with full access.";

const MAX_HOPS = 32;

export interface OutsideLineageDeps {
  store: Pick<Store, "botByThread" | "taskByThread" | "patchTask" | "messagesFor">;
  activeRun(threadId: string): RoutineRun | null;
  // Read lazily: index.ts builds the coordinator after this module.
  node(id: string): HandoffView | undefined;
  active(): HandoffView[];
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

  function handedFrom(nodeId: string | undefined): string[] {
    const sources: string[] = [];
    let node = nodeId ? deps.node(nodeId) : undefined;
    for (let steps = 0; node && steps < MAX_HOPS; steps++) {
      if (node.id !== nodeId) sources.push(node.threadId);
      if (node.id === node.rootId) break;
      node = deps.node(node.parentId ?? node.rootId);
    }
    return sources;
  }

  const outsideDrivenThread = (threadId: string): boolean => outsideDriven(threadId, {
    marked,
    webhookRun: (id) => deps.activeRun(id)?.triggerSource === "webhook",
    webhookPosted: (id) => store.messagesFor(id).some((line) => line.webhookPost),
    handedFrom: (id) => deps.active().filter((node) => node.threadId === id).flatMap((node) => handedFrom(node.id)),
  });

  const carry = (fromThreadId: string, toThreadId: string): void => {
    if (outsideDrivenThread(fromThreadId)) mark(toThreadId);
  };

  function settle(runs: readonly RoutineRun[]): void {
    for (const run of runs) {
      if (run.triggerSource !== "webhook" || !run.threadId) continue;
      if (run.eventSource !== "wait" && run.eventSource !== "routine") mark(run.threadId);
    }
    for (const node of deps.active()) {
      if (handedFrom(node.id).some((threadId) => outsideDrivenThread(threadId))) mark(node.threadId);
    }
  }

  return { mark, carry, settle, outsideDrivenThread };
}
