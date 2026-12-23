import type { Bot } from "@/state/store";

export function inGroupChat(bot: { threadId?: string; tasks?: ReadonlyArray<{ threadId: string; chatGroup?: unknown }> }): boolean {
  return Boolean(bot.tasks?.some((task) => task.threadId === bot.threadId && task.chatGroup));
}

export function busyOnRow(bot: Pick<Bot, "busy" | "tasks">): boolean {
  const running = bot.tasks?.filter((task) => task.busy) ?? [];
  return Boolean(bot.busy) && !(running.length > 0 && running.every((task) => task.chatGroup));
}
