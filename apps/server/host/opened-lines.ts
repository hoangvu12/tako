import type { StoppedBy, WireOpenedThread } from "../../../packages/shared/bot-work.ts";
import type { Store } from "../store.ts";

/** The one line of a subagent in the chat that opened it. */
export function createOpenedLines(store: Pick<Store, "messagesFor" | "appendMessage" | "patchMessage">) {
  function set(parentThreadId: string, threadId: string, standing: { state: WireOpenedThread["state"]; stoppedBy?: StoppedBy }): void {
    const row = store.messagesFor(parentThreadId).findLast((message) => message.opened?.threadId === threadId);
    if (!row) return;
    const { stoppedBy: _before, ...opened } = row.opened!;
    if (row.opened!.state !== standing.state || standing.stoppedBy) store.patchMessage(parentThreadId, row.id, { opened: { ...opened, ...standing } });
  }

  return {
    opened(parentThreadId: string, thread: Omit<WireOpenedThread, "state">): void {
      store.appendMessage(parentThreadId, { role: "bot", kind: "activity", opened: { ...thread, state: "running" } });
    },
    set,
    ended(parentThreadId: string, threadId: string, ended: { ok: boolean; stopped: boolean }): void {
      const row = store.messagesFor(parentThreadId).findLast((message) => message.opened?.threadId === threadId);
      if (row?.opened?.state === "stopped") return;
      set(parentThreadId, threadId, ended.stopped ? { state: "stopped", stoppedBy: { kind: "person" } } : { state: ended.ok ? "finished" : "failed" });
    },
  };
}

export type OpenedLines = ReturnType<typeof createOpenedLines>;
