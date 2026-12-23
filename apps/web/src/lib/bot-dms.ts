import type { Bot, Task } from "@/state/store";
import type { BotRef } from "../../../../packages/shared/bot-work";

export interface BotDm {
  withBot: BotRef;
  halves: { botId: string; threadId: string }[];
  working: boolean;
  at: number;
}

const changedAt = (task: Task) => task.updatedAt ?? task.createdAt;

export function botDms(bots: readonly Bot[], botId: string): BotDm[] {
  const names = new Map(bots.map((bot) => [bot.id, bot.name]));
  const dms = new Map<string, BotDm>();
  const ownHalvesFirst = [...bots].sort((a, b) => Number(b.id === botId) - Number(a.id === botId));
  for (const bot of ownHalvesFirst) {
    for (const task of bot.tasks ?? []) {
      const opener = task.openedBy;
      if (opener?.kind !== "pair" || (bot.id !== botId && opener.botId !== botId)) continue;
      const other = bot.id === botId ? opener.botId : bot.id;
      const dm = dms.get(other) ?? { withBot: { botId: other, name: names.get(other) ?? opener.name }, halves: [], working: false, at: 0 };
      dm.halves.push({ botId: bot.id, threadId: task.threadId });
      dm.working ||= Boolean(task.busy || task.waitingForTeammates);
      dm.at = Math.max(dm.at, changedAt(task));
      dms.set(other, dm);
    }
  }
  return [...dms.values()].sort((a, b) => b.at - a.at);
}
