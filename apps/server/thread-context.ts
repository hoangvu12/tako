import type { RuntimeEvent } from "../../packages/shared/runtime-events.ts";
import type { TaskUsage } from "../../packages/shared/wire.ts";
import type { ModelCatalog } from "./contracts.ts";
import { modelContextWindow } from "./model-context-window.ts";
import type { Store, TaskRecord } from "./store.ts";

type Context = NonNullable<TaskUsage["context"]>;

export interface ThreadContextDeps {
  store: Pick<Store, "botByThread" | "taskByThread" | "patchTask">;
  onCompacted(threadId: string): void;
  runningModel(threadId: string): { model?: string; catalog?: ModelCatalog };
}

const NO_USAGE: TaskUsage = { input: 0, output: 0, costUsd: null, turns: 0 };

const context = (tokens: number | undefined, window: number | undefined): Context => ({ ...(tokens ? { tokens } : {}), ...(window ? { window } : {}) });

export function createThreadContexts(deps: ThreadContextDeps) {
  const reported = new Map<string, Context>();
  const taskOf = (threadId: string) => {
    const bot = deps.store.botByThread(threadId);
    return bot ? deps.store.taskByThread(bot.id, threadId) : undefined;
  };
  const windowOf = (threadId: string) => {
    const { model, catalog } = deps.runningModel(threadId), task = taskOf(threadId);
    return reported.get(threadId)?.window
      ?? (model !== undefined && task?.lastContextModel === model ? task.usage?.context?.window : undefined)
      ?? catalog?.options.find((option) => option.id === model)?.contextWindow
      ?? modelContextWindow(model);
  };

  const save = (threadId: string, next: Context) => {
    const bot = deps.store.botByThread(threadId);
    if (bot) deps.store.patchTask(bot.id, threadId, { usage: { ...NO_USAGE, ...taskOf(threadId)?.usage, context: next }, lastContextModel: deps.runningModel(threadId).model });
  };

  const saveReported = (threadId: string) => {
    const tokens = reported.get(threadId)?.tokens;
    if (tokens !== undefined) save(threadId, context(tokens, windowOf(threadId)));
    reported.delete(threadId);
  };

  return {
    report({ threadId, contextTokens, contextWindow }: { threadId: string; contextTokens?: number; contextWindow?: number }): void {
      const last = reported.get(threadId);
      reported.set(threadId, context(contextTokens || last?.tokens, contextWindow || last?.window));
    },

    withWindow(event: RuntimeEvent): RuntimeEvent {
      if (event.type !== "thread.token-usage.updated" || event.contextTokens === undefined || event.contextWindow !== undefined) return event;
      const contextWindow = windowOf(event.threadId);
      return contextWindow === undefined ? event : { ...event, contextWindow };
    },

    compacted(threadId: string, tokensAfter?: number): void {
      deps.onCompacted(threadId);
      reported.set(threadId, context(tokensAfter, reported.get(threadId)?.window));
      save(threadId, context(tokensAfter, windowOf(threadId)));
    },

    usage(threadId: string, task: Pick<TaskRecord, "usage"> | undefined | null = taskOf(threadId)): TaskUsage | undefined {
      const tokens = reported.get(threadId)?.tokens;
      return tokens === undefined ? task?.usage : { ...NO_USAGE, ...task?.usage, context: context(tokens, windowOf(threadId)) };
    },

    saveReported,

    shutdown(): void {
      for (const threadId of Array.from(reported.keys())) saveReported(threadId);
    },

    take(threadId: string): Context & { model?: string } {
      const last = { ...context(reported.get(threadId)?.tokens, windowOf(threadId)), model: deps.runningModel(threadId).model };
      reported.delete(threadId);
      return last;
    },
  };
}
