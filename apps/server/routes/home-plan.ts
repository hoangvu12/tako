import { z } from "zod";

import { defaultBotPerson } from "../../../packages/shared/default-bot.ts";
import { SET_UP_AGAIN, STOPS_WORKING, type HomePlan, type StaysBehind } from "../../../packages/shared/device-move.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import type { BotRecord } from "../store.ts";
import { PASS, type RouteHandler } from "./table.ts";

const ANSWER_MS = 10_000;
const mainBotHere = linkRoute("main-bot-here", z.object({}), z.object({ here: z.boolean() }));
const mainBotLeaves = linkRoute("main-bot-leaves", z.object({ home: z.string(), joins: z.boolean() }),
  z.object({ name: z.string().nullable(), staysBehind: z.array(z.object({ kind: z.enum([...STOPS_WORKING, ...SET_UP_AGAIN]), names: z.array(z.string()) })) }));

export function createHomePlanRoutes({ link, bots, staysBehind }: {
  link: Pick<DeviceLink, "devices" | "call" | "handle">;
  bots(): readonly BotRecord[];
  staysBehind(bot: BotRecord, deviceId: string, joinsMainBot: boolean): Promise<StaysBehind[]>;
}): RouteHandler {
  const mainBot = () => bots().find((bot) => bot.defaultBot && !defaultBotPerson(bot) && bot.movedTo?.state !== "moved");
  const leaves = async (home: string, joins: boolean) => {
    const bot = mainBot();
    return bot ? { name: bot.name, staysBehind: await staysBehind(bot, home, joins) } : { name: null, staysBehind: [] };
  };
  link.handle(mainBotHere, async () => ({ here: Boolean(mainBot()) }));
  link.handle(mainBotLeaves, ({ home, joins }) => leaves(home, joins));

  return async ({ res, url, path, method, json }) => {
    if (path !== "/api/home/plan") return PASS;
    if (method !== "GET") return json(res, 405, { error: "method not allowed" });
    const target = link.devices().find((device) => device.id === url.searchParams.get("home"));
    if (!target) return json(res, 404, { error: "No such device." });
    let joins: boolean;
    try {
      joins = target.self ? Boolean(mainBot()) : (await link.call(target.id, mainBotHere, {}, { timeoutMs: ANSWER_MS })).here;
    } catch {
      return json(res, 502, { error: `${target.name} did not answer.` });
    }
    const others = link.devices().filter((device) => device.id !== target.id && (device.self || device.online));
    const answers = await Promise.all(others.map((device) => (device.self ? leaves(target.id, joins) : link.call(device.id, mainBotLeaves, { home: target.id, joins }, { timeoutMs: ANSWER_MS }).catch(() => null))));
    const all = new Map<StaysBehind["kind"], Set<string>>();
    for (const { kind, names } of answers.flatMap((answer) => answer?.staysBehind ?? [])) all.set(kind, new Set([...(all.get(kind) ?? []), ...names]));
    const plan: HomePlan = {
      staysBehind: [...all].map(([kind, names]) => ({ kind, names: [...names].sort() })),
      moves: joins ? null : answers.find((answer) => answer?.name)?.name ?? null,
    };
    return json(res, 200, plan);
  };
}
