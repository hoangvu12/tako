import { z } from "zod";

import { defaultBotPerson } from "../../../packages/shared/default-bot.ts";
import type { HomePlan, StaysBehind } from "../../../packages/shared/device-move.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import { movePlan, notYetTold, staysBehindSchema } from "../device-move/stays-behind.ts";
import type { ApprovedLists } from "../home/home.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

const ANSWER_MS = 10_000;
const mainBotHere = linkRoute("main-bot-here", z.object({}), z.object({ here: z.boolean() }));
const mainBotLeaves = linkRoute("main-bot-leaves", z.object({ home: z.string(), joins: z.boolean() }),
  z.object({ name: z.string().nullable(), staysBehind: staysBehindSchema }));

export type PlannedHome = { plan: HomePlan; lists: ApprovedLists } | { status: number; error: string };

function merged(lists: ApprovedLists): StaysBehind[] {
  const all = new Map<StaysBehind["kind"], Set<string>>();
  for (const { kind, names } of Object.values(lists).flat()) all.set(kind, new Set([...(all.get(kind) ?? []), ...names]));
  return [...all].map(([kind, names]) => ({ kind, names: [...names].sort() }));
}

export function createHomePlan({ link, bots, staysBehind, approvedFor }: {
  link: Pick<DeviceLink, "devices" | "call" | "handle">;
  bots(): readonly BotRecord[];
  staysBehind(bot: BotRecord, deviceId: string, joinsMainBot: boolean): Promise<StaysBehind[]>;
  approvedFor(home: string): ApprovedLists;
}): { planFor(home: string): Promise<PlannedHome>; routes: RouteHandler } {
  const mainBot = () => bots().find((bot) => bot.defaultBot && !defaultBotPerson(bot) && bot.movedTo?.state !== "moved");
  const leaves = async (home: string, joins: boolean) => {
    const bot = mainBot();
    return bot ? { name: bot.name, staysBehind: await staysBehind(bot, home, joins) } : { name: null, staysBehind: [] };
  };
  link.handle(mainBotHere, async () => ({ here: Boolean(mainBot()) }));
  link.handle(mainBotLeaves, ({ home, joins }) => leaves(home, joins));

  async function planFor(home: string): Promise<PlannedHome> {
    const target = link.devices().find((device) => device.id === home);
    if (!target) return { status: 404, error: "No such device." };
    let joins: boolean;
    try {
      joins = target.self ? Boolean(mainBot()) : (await link.call(target.id, mainBotHere, {}, { timeoutMs: ANSWER_MS })).here;
    } catch {
      return { status: 502, error: `${target.name} did not answer, so Home did not change.` };
    }
    const others = link.devices().filter((device) => device.id !== target.id && (device.self || device.online));
    const answers = await Promise.all(others.map(async (device) => {
      const answer = await (device.self ? leaves(target.id, joins) : link.call(device.id, mainBotLeaves, { home: target.id, joins }, { timeoutMs: ANSWER_MS }).catch(() => null));
      return answer?.name ? [{ device: device.id, name: answer.name, list: answer.staysBehind }] : [];
    })).then((found) => found.flat());
    const lists: ApprovedLists = Object.fromEntries(answers.map(({ device, list }) => [device, list]));
    const approved = approvedFor(target.id);
    const needsYes = answers.some(({ device, list }) => notYetTold(list, approved[device] ?? []).length > 0);
    const { staysBehind, confirm } = movePlan(merged(lists));
    return { lists, plan: { staysBehind, moves: joins ? null : answers[0]?.name ?? null, ...(needsYes ? { confirm } : {}) } };
  }

  return {
    planFor,
    routes: async ({ res, url, path, method, json }) => {
      if (path !== "/api/home/plan") return PASS;
      if (method !== "GET") return json(res, 405, { error: "method not allowed" });
      const planned = await planFor(url.searchParams.get("home") ?? "");
      return "error" in planned ? json(res, planned.status, { error: planned.error }) : json(res, 200, planned.plan);
    },
  };
}
