import { apartThread } from "../../packages/shared/wire.ts";
import type { Store } from "./store.ts";

type SideStore = Pick<Store, "tasks" | "patchTask" | "activePath">;

export function startsSideConversation(store: Pick<Store, "tasks">, botId: string, exceptThreadId?: string): boolean {
  return store.tasks(botId).some((task) => task.threadId !== exceptThreadId && !apartThread(task) && task.archivedAt === undefined && !task.openedBy);
}

/** Marks a conversation the person just started as a side one when they already have another open conversation here. */
export function markSideConversation(store: Pick<Store, "tasks" | "patchTask">, botId: string, threadId: string): boolean {
  if (!startsSideConversation(store, botId, threadId)) return false;
  store.patchTask(botId, threadId, { side: true });
  return true;
}

export function archiveEmptySideConversations(store: SideStore, botId: string, openThreadId: string, busy: (threadId: string) => boolean = () => false, now = Date.now()): string[] {
  const archived: string[] = [];
  for (const task of store.tasks(botId)) {
    if (task.side !== true || task.archivedAt !== undefined || task.pinned === true || task.threadId === openThreadId || busy(task.threadId)) continue;
    if (store.activePath(task.threadId).some((message) => message.role === "user")) continue;
    store.patchTask(botId, task.threadId, { archivedAt: now });
    archived.push(task.threadId);
  }
  return archived;
}

export function keepPromotedMain(store: Pick<Store, "taskByThread" | "patchTask">, botId: string, main: string | undefined): void {
  if (main && store.taskByThread(botId, main)?.side) store.patchTask(botId, main, { side: undefined });
}
