import { READY_BOTS, readyBot, type ReadyBot } from "../web/src/lib/ready-bots.ts";

export type ReadyBotSummary = { template: string; name: string; title: string; description: string; category: string; apps: string[] };

export function readyBotSummaries(): ReadyBotSummary[] {
  return READY_BOTS.map((bot) => ({ template: bot.id, name: bot.name, title: bot.title, description: bot.description, category: bot.category, apps: bot.apps }));
}

export function readyBotTemplate(id: unknown): ReadyBot | undefined {
  return typeof id === "string" ? readyBot(id.trim()) : undefined;
}

export function templateRoutineHints(bot: ReadyBot): string[] {
  return (bot.routines ?? []).map((routine) => {
    const schedule = routine.schedule as { time?: unknown };
    const when = typeof schedule.time === "string" ? ` at ${schedule.time}` : "";
    return `${routine.name}${when}: ${routine.prompt}`;
  });
}
