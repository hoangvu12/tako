import { automationsOf, switchAutomation } from "./bot-moves.ts";
import type { LimitHold } from "./host/limit-hold.ts";
import type { JobSupervisor } from "./jobs/supervisor.ts";
import type { RoutineManager } from "./routines.ts";
import type { BotRecord, Store } from "./store.ts";
import type { WaitManager } from "./waits.ts";
import type { WebhookManager } from "./webhooks.ts";

interface Automations {
  routines(): Pick<RoutineManager, "listRoutines" | "update" | "resumeAfterArchive" | "lookAgain"> | null;
  webhooks(): Pick<WebhookManager, "list" | "update"> | null;
  waits: Pick<WaitManager, "resumeAfterArchive" | "lookAgain">;
  limitHold: Pick<LimitHold, "resumeAfterArchive">;
  jobs: Pick<JobSupervisor, "pauseForArchive" | "resumeAfterArchive">;
}

const SAVE_AGAIN_MS = 60_000;

export function assertNotArchived(bot: Pick<BotRecord, "name" | "hidden" | "movedTo"> | null | undefined): void {
  if (bot?.hidden && !bot.movedTo) throw Object.assign(new Error(`${bot.name} is archived. Unarchive it to switch this on.`), { status: 409, code: "archived" });
}

export function pauseWhileArchived(store: Pick<Store, "bots" | "bot" | "patchBot" | "onChange">, automations: Automations): (botId: string) => void {
  const settling = new Set<string>(), later = new Set<string>();

  const missedSince = (keys: readonly string[]): number => (automations.routines()?.listRoutines() ?? []).reduce(
    (since, { id, nextRunAt }) => nextRunAt !== null && nextRunAt <= since && keys.includes(`routine:${id}`) ? nextRunAt - 1 : since, Date.now());

  function pause(bot: BotRecord): void {
    const on = automationsOf(automations, bot.id).filter((automation) => automation.on).map((automation) => automation.key);
    if (bot.archivedAt === undefined || on.length) {
      store.patchBot(bot.id, { archivedAt: bot.archivedAt ?? missedSince(on), ...(on.length ? { pausedByArchive: [...new Set([...bot.pausedByArchive ?? [], ...on])] } : {}) });
    }
    for (const key of on) switchAutomation(automations, key, false);
    automations.jobs.pauseForArchive(bot.id);
  }

  function resume(bot: BotRecord): void {
    const { archivedAt, pausedByArchive: paused = [] } = bot;
    if (archivedAt === undefined && !paused.length) return;
    const here = new Set(automationsOf(automations, bot.id).map((automation) => automation.key));
    try {
      if (archivedAt !== undefined) {
        const routineIds = paused.filter((key) => key.startsWith("routine:") && here.has(key)).map((key) => key.slice("routine:".length));
        automations.routines()?.resumeAfterArchive(bot.id, new Set(routineIds), archivedAt);
        automations.waits.resumeAfterArchive(bot.id, archivedAt);
        automations.limitHold.resumeAfterArchive(bot.id);
      }
      for (const key of paused) if (key.startsWith("webhook:") && here.has(key)) switchAutomation(automations, key, true);
    } catch (error) {
      console.warn(`automations: ${bot.name} stays paused after unarchiving until this can be saved: ${(error as Error).message}`);
      settleLater(bot.id);
      return;
    }
    const onAnotherDevice = paused.filter((key) => key.startsWith("webhook:") && !here.has(key));
    store.patchBot(bot.id, { archivedAt: undefined, pausedByArchive: onAnotherDevice.length ? onAnotherDevice : undefined });
    automations.routines()?.lookAgain();
    automations.waits.lookAgain();
    automations.jobs.resumeAfterArchive(bot.id);
  }

  function settle(botId: string): void {
    const bot = store.bot(botId);
    if (!bot || bot.movedTo || settling.has(botId)) return;
    settling.add(botId);
    try { (bot.hidden ? pause : resume)(bot); } finally { settling.delete(botId); }
  }

  function settleLater(botId: string): void {
    if (later.has(botId)) return;
    later.add(botId);
    setTimeout(() => {
      later.delete(botId);
      try { settle(botId); } catch (error) {
        console.warn(`automations: archiving or unarchiving could not be saved yet: ${(error as Error).message}`);
        settleLater(botId);
      }
    }, SAVE_AGAIN_MS).unref();
  }

  for (const bot of store.bots) settle(bot.id);
  store.onChange((change) => { if (change.type === "bot") settle(change.botId); });
  return settle;
}
