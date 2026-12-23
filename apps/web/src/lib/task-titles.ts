import type { Bot } from "@/state/store";

export function taskTitles(bots: readonly Bot[]): (threadId: string) => string | undefined {
  const titles = new Map(bots.flatMap((bot) => (bot.tasks ?? []).map((task) => [task.threadId, task.title] as const)));
  return (threadId) => titles.get(threadId);
}
