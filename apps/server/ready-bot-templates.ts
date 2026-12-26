// The ready-made bots the app's gallery offers, for a bot that creates one by chat (create_bot template). The same data as
// the gallery, so a bot made by chat is as good as one picked by hand.
import { WEEKDAYS } from "../../packages/shared/cron-label.ts";
import { READY_BOTS, readyBot, type ReadyBot } from "../web/src/lib/ready-bots.ts";

export type ReadyBotSummary = { template: string; name: string; title: string; description: string; category: string; apps: string[] };

export function readyBotSummaries(): ReadyBotSummary[] {
  return READY_BOTS.map((bot) => ({ template: bot.id, name: bot.name, title: bot.title, description: bot.description, category: bot.category, apps: bot.apps }));
}

export function readyBotTemplate(id: unknown): ReadyBot | undefined {
  return typeof id === "string" ? readyBot(id.trim()) : undefined;
}

export function templateRoutineHints(bot: ReadyBot): string[] {
  return (bot.routines ?? []).map(({ name, prompt, schedule }) => {
    if (schedule.type !== "daily") return `${name}: ${prompt}`;
    const days = schedule.weekdays.length === 7 ? "every day" : `on ${schedule.weekdays.map((day) => WEEKDAYS[day]).join(", ")}`;
    return `${name} (${days} at ${schedule.time}): ${prompt}`;
  });
}
