import { randomUUID } from "node:crypto";

import { automationsOf, switchAutomation } from "./bot-moves.ts";
import type { RoutineManager } from "./routines.ts";
import type { BotRecord, Store } from "./store.ts";
import type { WebhookManager } from "./webhooks.ts";

interface Automations {
  routines(): Pick<RoutineManager, "listRoutines" | "listRuns" | "update" | "adopt"> | null;
  webhooks(): Pick<WebhookManager, "list" | "update"> | null;
}

export function assertNotArchived(bot: Pick<BotRecord, "name" | "hidden" | "movedTo"> | null | undefined): void {
  if (bot?.hidden && !bot.movedTo) throw Object.assign(new Error(`${bot.name} is archived. Unarchive it to switch this on.`), { status: 409, code: "archived" });
}

export function pauseWhileArchived(store: Pick<Store, "bots" | "bot" | "patchBot" | "onChange">, automations: Automations): (botId: string) => void {
  const settling = new Set<string>();

  function pause(bot: BotRecord): void {
    const all = automationsOf(automations, bot.id), queued = new Set((automations.routines()?.listRuns() ?? []).filter((run) => run.status === "queued").map((run) => `routine:${run.routineId}`));
    const on = all.filter((automation) => automation.on).map((automation) => automation.key);
    if (on.length) store.patchBot(bot.id, { pausedByArchive: [...new Set([...bot.pausedByArchive ?? [], ...on])] });
    for (const { key, on } of all) if (on || queued.has(key)) switchAutomation(automations, key, false);
  }

  function skipPassedLimitReset(key: string): void {
    const now = Date.now(), routines = automations.routines();
    const isPassedReset = (routine: { id: string; nextRunAt: number | null; schedule: { type: string } }) => `routine:${routine.id}` === key && routine.schedule.type === "limit_reset" && routine.nextRunAt !== null && routine.nextRunAt <= now;
    if (!routines?.listRoutines().some(isPassedReset)) return;
    routines.adopt((held) => held.routines.filter(isPassedReset).map((routine) => {
      const { id, name, prompt, target, botId, runOn } = routine;
      held.runs.push({ id: randomUUID(), routineId: id, routineName: name, prompt, target, botId, runOn, scheduledFor: routine.nextRunAt!, status: "cancelled", manual: false, triggerSource: "schedule",
        attachments: [], createdAt: now, finishedAt: now, error: "Its time passed while the bot was archived" });
      return Object.assign(routine, { nextRunAt: null });
    }));
  }

  function resume(bot: BotRecord): void {
    const paused = bot.pausedByArchive;
    if (!paused) return;
    const here = new Set(automationsOf(automations, bot.id).map((automation) => automation.key));
    for (const key of paused.filter((one) => here.has(one))) {
      try {
        switchAutomation(automations, key, true);
        skipPassedLimitReset(key);
      } catch (error) { console.warn(`automations: ${key} stays off after unarchiving: ${(error as Error).message}`); }
    }
    const onAnotherDevice = paused.filter((key) => key.startsWith("webhook:") && !here.has(key));
    store.patchBot(bot.id, { pausedByArchive: onAnotherDevice.length ? onAnotherDevice : undefined });
  }

  function settle(botId: string): void {
    const bot = store.bot(botId);
    if (!bot || bot.movedTo || settling.has(botId)) return;
    settling.add(botId);
    try { (bot.hidden ? pause : resume)(bot); } finally { settling.delete(botId); }
  }

  for (const bot of store.bots) settle(bot.id);
  store.onChange((change) => { if (change.type === "bot") settle(change.botId); });
  return settle;
}
