import { z } from "zod";

import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkRoute } from "../device-link/route.ts";
import { canReach, type RosterMember } from "../peer-roster.ts";
import { appScriptIn, appScriptRefusal } from "../routine-app-script.ts";
import { setsScript } from "../routine-script.ts";
import type { UsageParts } from "../routine-usage-report.ts";
import type { JsonValue } from "../schema.ts";
import type { BotRecord } from "../store.ts";
import { parseTriggerRequest, setsUpAutomations, triggerTarget, type AutomationsElsewhere, type ParsedTriggerRequest, type TriggerListing, type TriggerReach } from "../trigger-tools.ts";

const DEADLINE_MS = 10_000;

const listing = z.custom<TriggerListing>((value) => typeof value === "object" && value !== null);
const asker = z.object({ botId: z.string().min(1), name: z.string(), threadId: z.string().min(1) });
export type Asker = z.output<typeof asker>;
type Result = { status: number; body: Record<string, unknown> };

export const automationsRead = linkRoute("automations-read",
  z.object({ botIds: z.array(z.string().min(1)).min(1).max(200), triggerId: z.string().min(1).optional() }),
  z.object({ listings: z.array(z.object({ botId: z.string(), listing })) }));
export const automationChange = linkRoute("automation-change",
  z.object({ botId: z.string().min(1), from: asker, request: z.record(z.string(), z.unknown()) }),
  z.object({ status: z.number().int(), body: z.record(z.string(), z.unknown()) }));

const period = z.object({ usd: z.number(), tokens: z.number(), unpricedTokens: z.number(), runs: z.number() });
export const automationsUsage = linkRoute("automations-usage", z.object({ botIds: z.array(z.string().min(1)).min(1).max(200) }), z.object({
  rows: z.array(z.object({ routineId: z.string(), botId: z.string(), name: z.string(), week: period, month: period })),
  automations: z.array(z.object({ id: z.string(), name: z.string(), kind: z.enum(["schedule", "webhook"]), everyMinutes: z.number().optional() })),
  runsRoutine: z.array(z.tuple([z.string(), z.string()])),
}));

export interface AutomationsHere {
  usage(botIds: ReadonlySet<string>): UsageParts;
  bot(id: string): BotRecord | undefined;
  listing(botId: string, triggerId?: string): TriggerListing;
  change(bot: BotRecord, from: Asker, request: Record<string, unknown>): Promise<Result>;
}

type Parsed = Extract<ParsedTriggerRequest, { ok: true }>;
export interface ChangeServices {
  mainThread(botId: string): string;
  kindOf(id: string): "schedule" | "webhook";
  chainRefusal(bot: BotRecord, proposal: Extract<Parsed, { kind: "schedule" }>["proposal"]): string | null;
  schedule(input: { botId: string; threadId: string; proposal: Extract<Parsed, { kind: "schedule" }>["proposal"] }): Promise<Record<string, unknown>>;
  webhook(input: { botId: string; threadId: string; operation: Extract<Parsed, { kind: "webhook" }>["operation"]; payload?: JsonValue }): Record<string, unknown>;
}

export function changeHere(services: ChangeServices): AutomationsHere["change"] {
  return async (bot, from, request) => {
    const parsed = parseTriggerRequest({ ...request, fromBotId: bot.id, fromThreadId: from.threadId, forBotId: undefined }, services.kindOf);
    if (!parsed.ok) return { status: 400, body: { error: parsed.error } };
    const threadId = services.mainThread(bot.id);
    const where = { where: `in ${bot.name}'s own chat` };
    const payload = "payload" in parsed && parsed.payload !== undefined ? { payload: parsed.payload } : {};
    try {
      if (parsed.kind === "webhook") return { status: 201, body: { ...services.webhook({ botId: bot.id, threadId, operation: parsed.operation, ...payload }), ...where } };
      const refused = services.chainRefusal(bot, parsed.proposal);
      if (refused) return { status: 400, body: { error: refused } };
      return { status: 201, body: { ...await services.schedule({ botId: bot.id, threadId, proposal: parsed.proposal }), ...where } };
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      return { status: typeof status === "number" ? status : 400, body: { error: error instanceof Error ? error.message : String(error) } };
    }
  };
}

type Placed = RosterMember & { owner: string; device: string };

export interface AutomationsAcrossDeps {
  link: Pick<DeviceLink, "id" | "name" | "devices" | "call" | "handle">;
  here: AutomationsHere;
  directory(): Promise<{ members: Placed[]; incomplete?: string }>;
}

export function createAutomationsAcross(deps: AutomationsAcrossDeps) {
  const { link, here } = deps;
  const missing = (botId: string): TriggerListing => ({ now: new Date().toISOString(), timeZone: "", error: `${botId} doesn't run on ${link.name} now.` });

  link.handle(automationsRead, async ({ botIds, triggerId }) => ({
    listings: botIds.map((botId) => ({ botId, listing: here.bot(botId) ? here.listing(botId, triggerId) : missing(botId) })),
  }));
  link.handle(automationChange, async ({ botId, from, request }) => {
    const bot = here.bot(botId);
    if (!bot) throw new DeviceLinkError(404, `That bot doesn't run on ${link.name} now.`);
    return await here.change(bot, from, request);
  });

  link.handle(automationsUsage, async ({ botIds }) => {
    const { rows, automations, runsRoutine } = here.usage(new Set(botIds.filter((id) => here.bot(id))));
    return { rows: [...rows], automations: [...automations], runsRoutine: [...runsRoutine] };
  });

  const deviceOf = (owner: string, name: string): Pick<WireDevice, "id" | "name" | "online" | "lastSeenAt" | "unreachablePort"> =>
    link.devices().find((one) => one.id === owner) ?? { id: owner, name, online: false };

  async function ask<In extends z.ZodType, Out extends z.ZodType>(owner: string, name: string, route: LinkRoute<In, Out>, input: z.input<In>): Promise<z.output<Out> | string> {
    const device = deviceOf(owner, name);
    if (!device.online) return whyNotOnline(device);
    try {
      return await link.call(device.id, route, input, { timeoutMs: DEADLINE_MS });
    } catch (error) {
      return error instanceof DeviceLinkError && error.status < 500 ? `${device.name}: ${error.message}` : `${device.name} didn't answer in ${DEADLINE_MS / 1_000} s.`;
    }
  }

  function elsewhere(from: BotRecord, member: Placed, forBot: AutomationsElsewhere["forBot"]): AutomationsElsewhere {
    return {
      forBot,
      async read(triggerId, includeAddress) {
        const answer = await ask(member.owner, member.device, automationsRead, { botIds: [member.id], ...(triggerId ? { triggerId } : {}) });
        if (typeof answer === "string") return { now: new Date().toISOString(), timeZone: "", error: `${answer} ${member.name} runs there, so its automations can't be read now.` };
        const read = answer.listings[0]?.listing ?? missing(member.id);
        if (!includeAddress || !read.trigger) return read;
        return { ...read, trigger: { ...read.trigger, addressRefused: `${member.name} runs on ${member.device}: its address is on the automation's card there, under Copy address.` } };
      },
      async change(request, fromThreadId) {
        if (setsScript(request)) return { status: 403, body: { error: `A check that runs a command is set up from ${member.name}'s own chat on ${member.device}, where the person allows the command.` } };
        if (appScriptIn(request)) return { status: 403, body: { error: appScriptRefusal({ otherBot: true, outside: false, removed: false }) } };
        const answer = await ask(member.owner, member.device, automationChange, { botId: member.id, from: { botId: from.id, name: from.name, threadId: fromThreadId }, request });
        if (typeof answer === "string") return { status: 503, body: { error: `${answer} ${member.name} runs there, so nothing was changed. Read it back with trigger_info before trying again.` } };
        return { status: answer.status, body: { ...answer.body, device: member.device } };
      },
    };
  }

  return {
    async usageElsewhere(from: BotRecord) {
      const members = (await deps.directory()).members.filter((one) => one.owner !== link.id && canReach(from, one));
      const answers = await Promise.all([...new Set(members.map(({ owner }) => owner))].map((owner) => {
        const placed = members.filter((one) => one.owner === owner);
        return ask(owner, placed[0]!.device, automationsUsage, { botIds: placed.map(({ id }) => id) });
      }));
      return {
        bots: members.map(({ id, name }) => ({ id, name })),
        parts: answers.flatMap((answer) => (typeof answer === "string" ? [] : [{ ...answer, runsRoutine: new Map(answer.runsRoutine) }])),
        unreachable: answers.filter((answer) => typeof answer === "string"),
      };
    },
    async target(from: BotRecord, raw: unknown, reach: TriggerReach): Promise<AutomationsElsewhere | { status: number; error: string } | null> {
      const members = (await deps.directory()).members.filter((one) => one.owner !== link.id);
      const found = triggerTarget<RosterMember>(from, raw, (id) => members.find((one) => one.id === id), members, reach);
      if ("error" in found) return found.status === 404 ? null : found;
      const member = found.forBot && members.find((one) => one.id === found.forBot!.botId);
      return member ? elsewhere(from, member, found.forBot!) : null;
    },
    async everywhere(from: BotRecord, reach: TriggerReach) {
      const { members, incomplete } = await deps.directory();
      const owners = new Map<string, Placed[]>();
      for (const member of members.filter((one) => setsUpAutomations(from, one, reach))) owners.set(member.owner, [...owners.get(member.owner) ?? [], member]);
      const own = here.listing(from.id);
      const bots: Array<{ bot: string; botId: string; device: string; triggers: unknown[]; error?: string }> = [];
      const unreachable: Array<{ device: string; lastSeenAt?: string; error: string }> = [];
      await Promise.all([...owners].map(async ([owner, placed]) => {
        const answer = owner === link.id ? { listings: placed.map((one) => ({ botId: one.id, listing: here.listing(one.id) })) }
          : await ask(owner, placed[0]!.device, automationsRead, { botIds: placed.map((one) => one.id) });
        if (typeof answer === "string") {
          const device = deviceOf(owner, placed[0]!.device);
          return void unreachable.push({ device: device.name, ...(device.lastSeenAt ? { lastSeenAt: device.lastSeenAt } : {}), error: answer });
        }
        for (const { botId, listing: read } of answer.listings) {
          const member = placed.find((one) => one.id === botId)!;
          bots.push({ bot: member.name, botId, device: member.device, triggers: read.triggers ?? [], ...(read.error ? { error: read.error } : {}) });
        }
      }));
      bots.sort((a, b) => members.findIndex((one) => one.id === a.botId) - members.findIndex((one) => one.id === b.botId));
      return { now: own.now, timeZone: own.timeZone, bots, ...(unreachable.length ? { unreachable } : {}), ...(incomplete ? { incomplete } : {}) };
    },
  };
}
