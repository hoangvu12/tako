// trigger_info from chat: a bot's automations listed (with a webhook's or routine's private address when asked) and what
// they used. index.ts builds it once and hands it what it needs.

import { canManage, type RosterMember } from "./peer-roster.ts";
import type { RoutineManager } from "./routines.ts";
import { PASS, type RouteContext, type RouteHandler } from "./routes/table.ts";
import { routineUsageReport, type UsageReportInput } from "./routine-usage-report.ts";
import { listTriggers, type TriggerTarget } from "./trigger-tools.ts";
import { addressFor, addressRefusal, routineAddress } from "./webhook-address.ts";
import type { WebhookManager } from "./webhooks.ts";

type Bot = RosterMember & { color: string };

export interface TriggerInfoHostDeps {
  store: { bot(id: string): Bot | null | undefined };
  routines: () => RoutineManager;
  webhooks: WebhookManager;
  /** Where webhook addresses start: this computer's receiver, or the workspace's public address. */
  webhookBase: () => string;
  timeZone: () => string;
  /** Every bot, for the usage a bot may report: its own and those it manages. */
  bots?: () => readonly Bot[];
  /** Each automation's runs and use over 7 and 30 days, from the usage ledger. */
  routineUsage?: () => UsageReportInput["rows"];
}

export interface InternalTriggerContext {
  from: Bot;
  threadId: string;
  ownsThread: (botId: string, threadId: string) => boolean;
  /** A turn on a Cloud its owner did not drive. */
  guestDriven: boolean;
  /** A run a webhook started, or work one handed on. */
  outsideDriven: () => boolean;
  triggerTarget: (forBotId: unknown) => Promise<TriggerTarget>;
  everywhere: () => Promise<Record<string, unknown>>;
}

function status(error: unknown): number {
  return typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 400;
}

export function createTriggerInfoHost(deps: TriggerInfoHostDeps) {
  const listingOf = (botId: string, triggerId?: string) => listTriggers({
    botId, triggerId, routines: deps.routines().listRoutines(),
    webhooks: deps.webhooks.list(), runs: deps.routines().listRuns(), timeZone: deps.timeZone(), now: Date.now(),
  });

  /** trigger_info list and usage, for the bot whose turn holds the capability. */
  const internalRoutes = (context: InternalTriggerContext): RouteHandler => async ({ res, url, path, method, json }: RouteContext) => {
    if (method !== "GET" || (path !== "/api/internal/triggers" && path !== "/api/internal/trigger-usage")) return PASS;
    if (!context.ownsThread(context.from.id, context.threadId)) return json(res, 403, { error: "source conversation does not belong to sender" });
    if (path === "/api/internal/trigger-usage") {
      if (context.guestDriven || context.outsideDriven()) return json(res, 403, { error: "Only the person's own conversation reads what automations used. Tell them to ask there." });
      const bots = new Map([context.from, ...(deps.bots?.() ?? []).filter((bot) => bot.id !== context.from.id && canManage(context.from, bot))].map((bot) => [bot.id, bot.name]));
      const routines = deps.routines().listRoutines().filter((routine) => bots.has(routine.botId));
      const hooks = deps.webhooks.list().filter((hook) => bots.has(hook.botId));
      return json(res, 200, routineUsageReport({
        rows: deps.routineUsage?.() ?? [],
        bots,
        automations: [
          ...routines.map((routine) => ({ id: routine.id, name: routine.name, kind: "schedule" as const, ...(routine.schedule.type === "interval" ? { everyMinutes: routine.schedule.everyMinutes } : {}) })),
          ...hooks.filter((hook) => !hook.routineId).map((hook) => ({ id: hook.id, name: hook.name, kind: "webhook" as const })),
        ],
        runsRoutine: new Map(hooks.filter((hook) => hook.routineId).map((hook) => [hook.id, hook.routineId!])),
      }));
    }
    const forBotId = url.searchParams.get("forBotId") ?? undefined;
    if (forBotId === "all") return json(res, 200, await context.everywhere());
    const target = await context.triggerTarget(forBotId);
    if ("error" in target) return json(res, target.status, { error: target.error });
    const triggerId = url.searchParams.get("triggerId") ?? undefined;
    const includeAddress = url.searchParams.get("includeAddress") === "1";
    if ("read" in target) return json(res, 200, await target.read(triggerId, includeAddress));
    const ownerId = target.forBot?.botId ?? context.from.id;
    const listing = listingOf(ownerId, triggerId);
    const shown = listing.trigger;
    if (!includeAddress || !shown) return json(res, 200, listing);
    const owner = deps.store.bot(ownerId);
    if (!owner) return json(res, 200, listing);
    const ask = { from: context.from, owner, guestDriven: context.guestDriven, outsideDriven: context.outsideDriven() };
    if (shown.kind === "schedule") {
      const refused = addressRefusal(ask);
      if (refused) return json(res, 200, { ...listing, trigger: { ...shown, addressRefused: refused } });
      let hookId: string;
      try {
        hookId = routineAddress(deps.webhooks, shown.id, ownerId, shown.name);
      } catch (error) {
        return json(res, status(error), { error: error instanceof Error ? error.message : String(error) });
      }
      return json(res, 200, { ...listing, trigger: { ...shown, ...addressFor(ask, deps.webhooks, hookId, deps.webhookBase()) } });
    }
    return json(res, 200, { ...listing, trigger: { ...shown, ...addressFor(ask, deps.webhooks, shown.id, deps.webhookBase()) } });
  };

  return { internalRoutes, listing: listingOf };
}
