import { betweenBots } from "../../../packages/shared/wire.ts";
import type { Store, TaskRecord } from "../store.ts";

type Threads = Pick<Store, "botByThread" | "taskByThread">;

export function* openedFrom(store: Threads, threadId: string): Generator<TaskRecord> {
  const bot = store.botByThread(threadId), seen = new Set<string>();
  for (let at: string | undefined = threadId; bot && at && !seen.has(at);) {
    seen.add(at);
    const task = store.taskByThread(bot.id, at);
    if (!task) return;
    yield task;
    at = task.openedBy?.threadId ?? task.parent?.threadId;
  }
}

export const worksInBotChat = (store: Threads, threadId: string): boolean =>
  [...openedFrom(store, threadId)].some((task) => betweenBots(task) || task.parent?.worksInBotChat === true);
