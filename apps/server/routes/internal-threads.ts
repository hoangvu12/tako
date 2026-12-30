import type { Coordinator } from "../coordinator.ts";
import type { WaitingQuestion } from "../host/question-routing.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { BotRecord, Store, TaskRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

type ThreadState = "running" | "waiting-on-you" | "queued" | "idle" | "closed";

interface ThreadRow {
  threadId: string; botId: string; botName: string; title: string;
  state: ThreadState;
  unread: boolean; openedAt: number; lastActivityAt: number; own: boolean;
  asksThePerson?: { question: string; since: number };
}

/** Only dispatch inside the internal capability gate: `from` and `fromThreadId` come from the caller's capability. */
export function createInternalThreadRoutes(deps: {
  store: Pick<Store, "tasks" | "taskByThread" | "appendMessage" | "patchTask" | "setTaskClosedBy">;
  coordinator: Pick<Coordinator, "awaitingAnswer" | "parkedDirect" | "activeDirect">;
  from: BotRecord;
  fromThreadId: string;
  ownsThread(botId: string, threadId: string): boolean;
  /** A turn that acts for the owner sees only owner-only conversations: a title is words too. */
  shown(threadId: string): boolean;
  threadBusy(botId: string, threadId: string): boolean;
  queuedThreadPosition(botId: string, threadId: string): number | null;
  questionsForThePerson(): readonly WaitingQuestion[];
}): RouteHandler {
  const { store, coordinator, from, fromThreadId } = deps;
  return async ({ res, path, method, json }) => {
    if (method === "GET" && path === "/api/internal/threads") {
      if (!deps.ownsThread(from.id, fromThreadId)) {
        return json(res, 403, { error: "source conversation does not belong to sender" });
      }
      const rows: ThreadRow[] = [];
      const stateOf = (bot: BotRecord, task: TaskRecord) => {
        if (task.activity === "waiting-on-you" || coordinator.awaitingAnswer(task.threadId)) return "waiting-on-you" as const;
        if (deps.threadBusy(bot.id, task.threadId)) return "running" as const;
        if (coordinator.parkedDirect(task.threadId)) return "waiting-on-you" as const;
        if (deps.queuedThreadPosition(bot.id, task.threadId) !== null) return "queued" as const;
        if (coordinator.activeDirect(task.threadId)) return "queued" as const;
        if (task.closedBy) return "closed" as const;
        return "idle" as const;
      };
      for (const task of store.tasks(from.id)) {
        if (!deps.shown(task.threadId)) continue;
        const state = stateOf(from, task);
        rows.push({
          threadId: task.threadId, botId: from.id, botName: from.name, title: task.title,
          state, unread: task.unread === true, openedAt: task.openedBy?.at ?? task.createdAt, lastActivityAt: task.updatedAt ?? task.createdAt,
          own: true,
        });
      }
      for (const asked of deps.questionsForThePerson()) {
        rows.push({
          threadId: asked.threadId, botId: asked.botId, botName: asked.bot, title: asked.thread, state: "waiting-on-you", unread: false,
          openedAt: asked.since, lastActivityAt: asked.since, own: false, asksThePerson: { question: asked.question, since: asked.since },
        });
      }
      rows.sort((a, b) => b.openedAt - a.openedAt);
      return json(res, 200, { threads: rows.slice(0, 100) });
    }
    const closeMatch = method === "POST" ? path.match(/^\/api\/internal\/threads\/([\w-]+)\/close$/) : null;
    if (!closeMatch) return PASS;
    if (!deps.ownsThread(from.id, fromThreadId)) {
      return json(res, 403, { error: "source conversation does not belong to sender" });
    }
    const threadId = closeMatch[1]!;
    const task = store.taskByThread(from.id, threadId);
    if (!task || !deps.shown(threadId)) return json(res, 404, { error: "no such thread: call list_threads for the ones you can close" });
    if (threadId === fromThreadId) return json(res, 400, { error: "you cannot close the thread you are speaking in: finish your turn instead" });
    if (coordinator.awaitingAnswer(threadId)) {
      return json(res, 409, { error: `#${task.title} is waiting on the person's answer to its question: it continues once they reply there, so leave it open` });
    }
    if (deps.threadBusy(from.id, threadId) || deps.queuedThreadPosition(from.id, threadId) !== null || coordinator.activeDirect(threadId)) {
      return json(res, 409, { error: `#${task.title} is still running: wait for it to finish (list_threads), or the person can stop it from the app` });
    }
    if (task.closedBy) {
      return json(res, 200, { closed: true, alreadyClosed: true, threadId, title: task.title, botName: from.name, closedBy: task.closedBy.name });
    }
    store.appendMessage(threadId, {
      role: "bot",
      kind: "activity",
      from: { botId: from.id, name: from.name, color: from.color },
      tool: { name: serverLine(conversationLanguage(threadId), "server.teammates.closedBy", { bot: from.name }), ok: true },
    });
    if (task.unread) store.patchTask(from.id, threadId, { unread: false });
    store.setTaskClosedBy(from.id, threadId, { botId: from.id, name: from.name, at: Date.now() });
    return json(res, 200, { closed: true, threadId, title: task.title, botName: from.name });
  };
}
