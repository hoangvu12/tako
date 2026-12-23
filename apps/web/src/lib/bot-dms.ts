import type { Bot } from "@/state/store";
import type { BotRef } from "../../../../packages/shared/bot-work";
import { betweenBots } from "../../../../packages/shared/wire";

/** Everything one bot and another have said to each other. A person reads it as one conversation. */
export interface BotDm {
  withBot: BotRef;
  /** Newest first, from both bots. */
  threads: { botId: string; threadId: string; updatedAt: number }[];
  working: boolean;
  at: number;
}

export function botDms(bots: readonly Bot[], botId: string): BotDm[] {
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  const dms = new Map<string, BotDm>();
  for (const bot of bots) {
    for (const task of bot.tasks ?? []) {
      const opener = task.openedBy;
      if (!opener || !betweenBots(task) || (bot.id !== botId && opener.botId !== botId)) continue;
      const other = bot.id === botId ? opener.botId : bot.id;
      const dm = dms.get(other) ?? { withBot: { botId: other, name: names.get(other) ?? opener.name }, threads: [], working: false, at: 0 };
      const updatedAt = task.updatedAt ?? task.createdAt;
      dm.threads.push({ botId: bot.id, threadId: task.threadId, updatedAt });
      dm.working ||= Boolean(task.busy || task.waitingForTeammates);
      dm.at = Math.max(dm.at, updatedAt);
      dms.set(other, dm);
    }
  }
  for (const dm of dms.values()) dm.threads.sort((a, b) => b.updatedAt - a.updatedAt);
  return [...dms.values()].sort((a, b) => b.at - a.at);
}
