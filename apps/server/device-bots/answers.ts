import type { IncomingMessage } from "node:http";

import type { WireDevice } from "../../../packages/shared/device-link.ts";
import { whyNotOnline } from "../device-link/link.ts";
import { onJsonBody, peekBody } from "../harness/http.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { mergeAccountChoices, mergeBattery, mergeBotFiles, mergeCsv, mergeDaily, mergeSearch, mergeTraces, mergeUsage, type DeviceName, type From } from "./merge.ts";
import type { TraceList } from "../../../packages/shared/usage-trace.ts";

export interface DeviceAnswer { status: number; type: string; bytes: Buffer }
type Handler = (ctx: RouteContext) => Promise<typeof PASS | void>;
type Json = Record<string, unknown>;

const TRACES_PER_READ = 100;
const EXPORT_BYTES = 8 * 1024 * 1024;
const names = (devices: readonly DeviceName[]) => devices.map(({ id, name }) => ({ id, name }));
const parsed = (answer: DeviceAnswer): Json => JSON.parse(answer.bytes.toString("utf8")) as Json;
const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

export async function bodyOf(req: IncomingMessage, limit?: number): Promise<Json> {
  try {
    return Object(JSON.parse((await peekBody(req, limit)).toString("utf8"))) as Json;
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

export function createAnswers(deps: {
  self(): DeviceName;
  others(): WireDevice[];
  botHolder(botId: string): string | undefined;
  threadHolder(threadId: string): string | undefined;
  ask(deviceId: string, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  own(ctx: RouteContext, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  forward(deviceId: string, ctx: RouteContext): Promise<void>;
}) {
  const moveAskedOf = new Map<string, string>();
  const holderOrSelf = (botId: string) => deps.botHolder(botId) ?? deps.self().id;
  const deviceFollowingMove = (botId: string, starts: boolean) => {
    const device = (starts ? undefined : moveAskedOf.get(botId)) ?? holderOrSelf(botId);
    if (starts) moveAskedOf.set(botId, device);
    return device;
  };

  async function fromOthers<T>(read: (deviceId: string) => Promise<T | null>): Promise<{ answers: Array<From<T>>; missing: DeviceName[] }> {
    const all = await Promise.all(deps.others().map(async (device) => ({ device, answer: device.online ? await read(device.id).catch(() => null) : null })));
    return { answers: all.flatMap(({ device, answer }) => (answer === null ? [] : [{ device: { id: device.id, name: device.name }, answer }])), missing: names(all.filter(({ answer }) => answer === null).map(({ device }) => device)) };
  }
  const readJson = <T>(path: string) => async (deviceId: string): Promise<T | null> => {
    const answer = await deps.ask(deviceId, "GET", path);
    return answer.status === 200 ? parsed(answer) as T : null;
  };
  const relay = ({ res }: RouteContext, answer: DeviceAnswer) => {
    res.writeHead(answer.status, { "content-type": answer.type });
    res.end(answer.bytes);
  };

  const merged = <T>(merge: (all: Array<From<T>>, ctx: RouteContext) => object): Handler => async (ctx) => {
    if (!deps.others().length) return PASS;
    const { answers, missing } = await fromOthers(readJson<T>(`${ctx.path}${ctx.url.search}`));
    onJsonBody(ctx.res, (body) => ("error" in (body as object) ? body : { ...merge([{ device: deps.self(), answer: body as T }, ...answers], ctx), missingDevices: missing }));
    return PASS;
  };
  const accountChoices = merged<Parameters<typeof mergeAccountChoices>[0][number]["answer"]>((all) => mergeAccountChoices(all, holderOrSelf));

  async function firstRoots(read: (path: string) => Promise<DeviceAnswer>, query: URLSearchParams, count: number): Promise<TraceList | DeviceAnswer> {
    let list: TraceList | null = null;
    for (let offset = 0; ;) {
      const page = new URLSearchParams(query);
      page.set("offset", String(offset));
      page.set("limit", String(Math.min(TRACES_PER_READ, count - offset)));
      const answer = await read(`/api/usage/traces?${page}`);
      if (answer.status !== 200) return answer;
      const next = parsed(answer) as unknown as TraceList;
      list = list ? { ...next, totals: list.totals, roots: [...list.roots, ...next.roots] } : next;
      if (next.next === undefined || next.next >= count) return list;
      offset = next.next;
    }
  }

  return {
    search: async (ctx) => {
      const asked = Number(ctx.url.searchParams.get("limit") ?? 40) || 1;
      return merged<{ hits: Array<{ messageId: string; at: number }> }>((all) => mergeSearch(all, Math.min(Math.max(asked, 1), 100)))(ctx);
    },
    usage: merged(mergeUsage),
    battery: merged(mergeBattery),
    daily: merged(mergeDaily),
    "bot-files": merged(mergeBotFiles),
    "account-choices": accountChoices,

    "account-choice": async (ctx) => {
      const { botId } = await bodyOf(ctx.req);
      const holder = typeof botId === "string" ? holderOrSelf(botId) : deps.self().id;
      if (holder === deps.self().id) return accountChoicesAfter(ctx);
      const device = deps.others().find((one) => one.id === holder);
      if (!device?.online) return deps.forward(holder, ctx);
      const saved = await deps.ask(holder, ctx.method, ctx.path, await peekBody(ctx.req)).catch(() => null);
      if (!saved) return ctx.json(ctx.res, 503, { error: `${device.name} did not answer, so this may or may not have gone through. Check before trying again.` });
      if (saved.status !== 200) return relay(ctx, saved);
      return accountChoicesAfter(ctx, await deps.own(ctx, "GET", "/api/connectors/account-choices"));
    },

    "usage-csv": async (ctx) => {
      const path = `${ctx.path}${ctx.url.search}`;
      const own = await deps.own(ctx, "GET", path);
      if (own.status !== 200) return relay(ctx, own);
      const { answers, missing } = await fromOthers(async (deviceId) => {
        const answer = await deps.ask(deviceId, "GET", path);
        return answer.status === 200 ? answer.bytes.toString("utf8") : null;
      });
      const csv = mergeCsv([{ device: deps.self(), answer: own.bytes.toString("utf8") }, ...answers]);
      const without = missing.length ? `-without-${missing.map(({ name }) => name.replace(/[^\w.-]+/g, "-")).join("-")}` : "";
      ctx.res.writeHead(200, { "content-type": own.type, "cache-control": "no-store", "content-disposition": `attachment; filename="usage${without}.csv"` });
      ctx.res.end(csv);
    },

    traces: async (ctx) => {
      const offset = Number(ctx.url.searchParams.get("offset") ?? 0), limit = Number(ctx.url.searchParams.get("limit") ?? 50);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > TRACES_PER_READ) return PASS;
      const own = await firstRoots((path) => deps.own(ctx, "GET", path), ctx.url.searchParams, offset + limit);
      if ("bytes" in own) return relay(ctx, own);
      const { answers, missing } = await fromOthers(async (deviceId) => {
        const list = await firstRoots((path) => deps.ask(deviceId, "GET", path), ctx.url.searchParams, offset + limit);
        return "bytes" in list ? null : list;
      });
      return ctx.json(ctx.res, 200, { ...mergeTraces([{ device: deps.self(), answer: own }, ...answers], { offset, limit }), missingDevices: missing });
    },

    trace: async (ctx) => {
      const path = `${ctx.path}${ctx.url.search}`;
      const own = await deps.own(ctx, "GET", path);
      if (own.status !== 404) return relay(ctx, own);
      const { answers, missing } = await fromOthers(readJson<Json>(path));
      if (answers[0]) return ctx.json(ctx.res, 200, answers[0].answer);
      if (!missing.length) return relay(ctx, own);
      return ctx.json(ctx.res, 404, { error: `No device that answered has this trace. ${deps.others().filter((device) => missing.some(({ id }) => id === device.id)).map(whyNotOnline).join(" ")}` });
    },

    "device-move": async (ctx) => {
      const botId = decodeURIComponent(ctx.path.split("/").at(-1)!);
      const device = deviceFollowingMove(botId, ctx.method === "POST");
      return device === deps.self().id ? PASS : deps.forward(device, ctx);
    },

    presence: async (ctx) => {
      const { threadId } = await bodyOf(ctx.req);
      const holder = typeof threadId === "string" ? deps.threadHolder(threadId) : undefined;
      if (holder) void deps.ask(holder, ctx.method, ctx.path, await peekBody(ctx.req)).catch(() => {});
      return PASS;
    },

    "team-export": async (ctx) => {
      const body = await bodyOf(ctx.req, EXPORT_BYTES);
      if (body.kind === "library") return PASS;
      const holders = [...new Set(ids(body.botIds).map(holderOrSelf))];
      if (holders.length > 1) return ctx.json(ctx.res, 409, { error: "Those bots live on different devices. Export each device's bots on their own." });
      if (holders[0] && holders[0] !== deps.self().id) return deps.forward(holders[0], ctx);
      const leftOut = holders.length ? [] : names(deps.others());
      onJsonBody(ctx.res, (answer) => (leftOut.length && !("error" in (answer as object)) ? { ...answer as object, missingDevices: leftOut } : answer));
      return PASS;
    },

    sections: async (ctx) => {
      const body = await bodyOf(ctx.req);
      const fields = ctx.method === "POST" ? ["botIds"] : ["addBotIds", "removeBotIds"];
      const holders = new Set(fields.flatMap((field) => ids(body[field])).map(holderOrSelf));
      const self = deps.self().id;
      if ([...holders].every((holder) => holder === self)) return PASS;
      const away = deps.others().find((device) => holders.has(device.id) && !device.online);
      if (away) return ctx.json(ctx.res, 503, { error: `${whyNotOnline(away).slice(0, -1)}, so nothing was changed.` });
      const path = `${ctx.path}${ctx.url.search}`;
      const done: string[] = [];
      const bots: unknown[] = [];
      let last: Json = {};
      for (const holder of [...holders].sort((a, b) => Number(a !== self) - Number(b !== self))) {
        const part = Buffer.from(JSON.stringify({ ...body, ...Object.fromEntries(fields.map((field) => [field, ids(body[field]).filter((id) => holderOrSelf(id) === holder)])) }));
        const elsewhere = holder !== self;
        const name = elsewhere ? deps.others().find((device) => device.id === holder)?.name ?? "another device" : deps.self().name;
        const answer = await (elsewhere ? deps.ask(holder, ctx.method, path, part) : deps.own(ctx, ctx.method, path, part)).catch(() => null);
        if (answer && answer.status < 300) {
          last = elsewhere && done.length ? last : parsed(answer);
          bots.push(...(parsed(answer).bots as unknown[]));
          done.push(name);
          continue;
        }
        const why = answer ? String(parsed(answer).error ?? `it answered ${answer.status}`) : "it did not answer, so its bots may or may not have moved";
        return ctx.json(ctx.res, answer?.status ?? 503, { error: `${name}: ${why}${done.length ? ` The bots on ${done.join(" and ")} were already changed.` : ""}` });
      }
      return ctx.json(ctx.res, 200, { ...last, bots });
    },
  } satisfies Record<string, Handler>;

  async function accountChoicesAfter(ctx: RouteContext, own?: DeviceAnswer): Promise<typeof PASS | void> {
    const read = { ...ctx, path: "/api/connectors/account-choices", url: new URL("/api/connectors/account-choices", ctx.url) };
    await accountChoices(read);
    return own ? ctx.json(ctx.res, 200, parsed(own)) : PASS;
  }
}

export type AnswerName = keyof ReturnType<typeof createAnswers>;
