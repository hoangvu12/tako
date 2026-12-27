import type { RoutineRun } from "../routines.ts";
import { APPROVAL_NOT_ANSWERED, APPROVAL_TYPED_OVER, RUN_APPROVAL_WAIT_MS } from "../routine-waits.ts";
import type { Store } from "../store.ts";

const LOOK_EVERY_MS = 60_000;

export interface RunApprovalsDeps {
  store: Pick<Store, "messagesFor" | "patchMessage">;
  runs(): ReadonlyArray<Pick<RoutineRun, "threadId" | "status" | "asked">>;
  closeOwnAsk(requestId: string, why: string): boolean;
  denyEngineAsk(threadId: string, requestId: string, message: string): void;
  now?: () => number;
}

export function createRunApprovals({ store, runs, closeOwnAsk, denyEngineAsk, now = Date.now }: RunApprovalsDeps) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const active = () => runs().filter((run) => run.threadId && (run.status === "running" || run.status === "waiting"));

  function markExpired(threadId: string, messageId: string): void {
    const card = store.messagesFor(threadId).find((message) => message.id === messageId)?.card;
    if (card) store.patchMessage(threadId, messageId, { card: { ...card, answered: "deny", dismissed: true, expired: true } });
  }

  function expireOwnAsks(threadId: string, askedBefore: number, why: string): void {
    for (const { id, at, card } of store.messagesFor(threadId)) {
      if (card?.tool && card.requestId && at <= askedBefore && closeOwnAsk(card.requestId, why)) markExpired(threadId, id);
    }
  }

  function tick(): void {
    for (const run of active()) expireOwnAsks(run.threadId!, now() - RUN_APPROVAL_WAIT_MS, APPROVAL_NOT_ANSWERED);
  }

  return {
    tick,
    start(): void { timer ??= setInterval(tick, LOOK_EVERY_MS); timer.unref(); },
    stop(): void { clearInterval(timer); timer = undefined; },

    typedOver(threadId: string): void {
      const run = active().find((one) => one.threadId === threadId);
      if (!run) return;
      expireOwnAsks(threadId, Infinity, APPROVAL_TYPED_OVER);
      for (const { approval, requestId } of run.asked ? [run.asked, ...run.asked.pending ?? []] : []) {
        const message = approval && requestId ? store.messagesFor(threadId).find((row) => row.card?.requestId === requestId) : undefined;
        if (!requestId || !message?.card || message.card.answered) continue;
        markExpired(threadId, message.id);
        denyEngineAsk(threadId, requestId, APPROVAL_TYPED_OVER);
      }
    },
  };
}
