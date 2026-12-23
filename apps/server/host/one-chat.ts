// Each bot has one chat: work a teammate sends it lands there, never in a thread of its own.
import type { Store, TaskRecord } from "../store.ts";

export interface OneChatDeps {
  store: Pick<Store, "taskByThread">;
  mainThread(botId: string): string | undefined;
  /** Security invariant: work from outside, or a Cloud guest's, may not reach (and so confine) the bot's own chat. */
  confined(fromThreadId: string, toThreadId: string): boolean;
}

export function createOneChat(deps: OneChatDeps) {
  const { store } = deps;
  /** The chat a teammate's direct message goes to, or undefined where it keeps the old routing: `thread` names another
   * thread, or the bot's chat is waiting on the sender's work (`waiting`: the threads up the sender's chain). */
  function home(botId: string, fromThreadId: string, thread: string, waiting: ReadonlySet<string>): TaskRecord | undefined {
    const threadId = deps.mainThread(botId);
    const task = threadId ? store.taskByThread(botId, threadId) : undefined;
    if (!task || task.archivedAt !== undefined || waiting.has(task.threadId) || deps.confined(fromThreadId, task.threadId)) return undefined;
    return thread === "standing" || thread === "new" || thread === task.threadId ? task : undefined;
  }

  return { home };
}
