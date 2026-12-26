import type { Store } from "../store.ts";
import { writeGreeting, type GreetingFacts } from "../new-chat-greeting.ts";

type ChatStore = Pick<Store, "bot" | "taskByThread" | "activePath">;

export function createNewChat(deps: {
  store(): ChatStore;
  notes(botId: string, threadId: string): string;
  language(threadId: string): string | undefined;
  writer(botId: string): ((prompt: string, options: { signal: AbortSignal; timeoutMs: number }) => Promise<string>) | null;
  fallback(threadId: string): string;
  post(threadId: string, text: string): void;
  log?(line: string): void;
}) {
  const greeting = new Set<string>();
  function facts(botId: string, threadId: string): GreetingFacts | null {
    const bot = deps.store().bot(botId);
    if (!bot) return null;
    return { botName: bot.name, ...(deps.language(threadId) ? { language: deps.language(threadId) } : {}), notes: bot.memoryEnabled === false ? "" : deps.notes(botId, threadId) };
  }
  function greetNewChat(botId: string, threadId: string): void {
    const store = deps.store();
    if (greeting.has(threadId) || !store.taskByThread(botId, threadId) || store.activePath(threadId).length) return;
    greeting.add(threadId);
    void writeGreeting({
      facts: facts(botId, threadId),
      generate: deps.writer(botId),
      fallback: deps.fallback(threadId),
      stillEmpty: () => Boolean(deps.store().taskByThread(botId, threadId)) && deps.store().activePath(threadId).length === 0,
      post: (text) => deps.post(threadId, text),
      ...(deps.log ? { log: deps.log } : {}),
    }).catch(() => undefined).finally(() => greeting.delete(threadId));
  }
  function leftForNewChat(botId: string, fromThreadId: string, newThreadId: string): void {
    const store = deps.store();
    if (fromThreadId === newThreadId || !store.taskByThread(botId, fromThreadId)) return;
    if (newThreadId) greetNewChat(botId, newThreadId);
  }
  return { leftForNewChat, greetNewChat };
}
