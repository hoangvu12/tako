import type { IncomingMessage } from "node:http";

import { READ_PARAM, type MissingDevices, type ReadHow, type UnheardDevice, type WireDevice } from "../../../packages/shared/device-link.ts";
import type { Holders } from "./places.ts";
import { READ_MS, within } from "./reads.ts";
import { changeSections } from "./sections.ts";
import { whyNotOnline } from "../device-link/link.ts";
import { onJsonBody, peekBody } from "../harness/http.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteContext } from "../routes/table.ts";
import { mergeAccountChoices, mergeBattery, mergeBotDesktops, mergeBotFiles, mergeCsv, mergeDaily, mergeSearch, mergeTraces, mergeUsage, type DeviceName, type From } from "./merge.ts";
import type { ManagedVpsInventory } from "../vps-computer.ts";
import type { TraceList } from "../../../packages/shared/usage-trace.ts";

export interface DeviceAnswer { status: number; type: string; bytes: Buffer }
type Handler = (ctx: RouteContext, holders: Holders) => Promise<typeof PASS | void>;
type Json = Record<string, unknown>;

const TRACES_PER_READ = 100;
const DESKTOPS_MS = 10_000;
const LAST_PARTS = 200;
const LAST_PART_MS = 24 * 60 * 60_000;
const NOBODY: Holders = new Map();
const EXPORT_BYTES = 8 * 1024 * 1024;
const names = (devices: readonly DeviceName[]) => devices.map(({ id, name }) => ({ id, name }));
export const parsed = (answer: DeviceAnswer): Json => JSON.parse(answer.bytes.toString("utf8")) as Json;
export const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);

function pathOf({ path, url }: RouteContext, { read, without = [] }: { read?: ReadHow; without?: string[] } = {}): string {
  const query = new URLSearchParams(url.searchParams);
  for (const param of [READ_PARAM, ...without]) query.delete(param);
  if (read) query.set(READ_PARAM, read);
  return query.size ? `${path}?${query}` : path;
}

export const mayHaveGoneThrough = (name: string) => `${name} did not answer, so this may or may not have gone through. Check before trying again.`;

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
  threadElsewhere(threadId: string): string | undefined;
  ask(deviceId: string, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  changedThere(deviceId: string): void;
  own(ctx: RouteContext, method: string, path: string, body?: Buffer): Promise<DeviceAnswer>;
  forward(deviceId: string, ctx: RouteContext): Promise<void>;
}) {
  const moveAskedOf = new Map<string, string>();
  const desktopOwners = new Map<string, string>();
  const lastParts = new Map<string, { answer: unknown; at: number }>();
  const holderOrSelf = (botId: string) => deps.botHolder(botId) ?? deps.self().id;
  const deviceFollowingMove = (botId: string, starts: boolean) => {
    const device = (starts ? undefined : moveAskedOf.get(botId)) ?? holderOrSelf(botId);
    if (starts) moveAskedOf.set(botId, device);
    return device;
  };

  function keepPart(key: string, answer: unknown): void {
    lastParts.delete(key);
    lastParts.set(key, { answer, at: Date.now() });
    if (lastParts.size > LAST_PARTS) lastParts.delete(lastParts.keys().next().value!);
  }

  async function fromOthers<T>(ctx: RouteContext, read: (deviceId: string) => Promise<T | null>, partOf = pathOf(ctx), waitMs = READ_MS): Promise<{ answers: Array<From<T>> } & Required<Pick<MissingDevices, "missingDevices">> & MissingDevices> {
    const how = ctx.url.searchParams.get(READ_PARAM);
    const answers: Array<From<T>> = [], missingDevices: UnheardDevice[] = [], notAskedYet: UnheardDevice[] = [];
    const asked = await Promise.all(deps.others().map(async ({ id, name, online }) => {
      const later = online && how === "known";
      return { device: { id, name }, later, answer: online && !later ? await within(read(id).catch(() => null), waitMs) : null };
    }));
    for (const { device, later, answer } of asked) {
      const key = `${device.id} ${partOf}`;
      if (answer !== null && answer !== "late") {
        if (how) keepPart(key, answer);
        answers.push({ device, answer });
        continue;
      }
      const kept = how ? lastParts.get(key) : undefined;
      const last = kept && Date.now() - kept.at < LAST_PART_MS ? kept : undefined;
      if (last) answers.push({ device, answer: last.answer as T, partFrom: last.at });
      (later ? notAskedYet : missingDevices).push({ ...device, ...(last ? { partFrom: last.at } : {}) });
    }
    return { answers, missingDevices, ...(notAskedYet.length ? { notAskedYet } : {}) };
  }
  const readJson = <T>(path: string) => async (deviceId: string): Promise<T | null> => {
    const answer = await deps.ask(deviceId, "GET", path);
    return answer.status === 200 ? parsed(answer) as T : null;
  };
  const relay = ({ res }: RouteContext, answer: DeviceAnswer) => {
    res.writeHead(answer.status, { "content-type": answer.type });
    res.end(answer.bytes);
  };

  const merged = <T>(merge: (all: Array<From<T>>, ctx: RouteContext) => object, waitMs?: number): Handler => async (ctx) => {
    if (!deps.others().length) return PASS;
    const { answers, ...unheard } = await fromOthers(ctx, readJson<T>(pathOf(ctx, ctx.url.searchParams.has(READ_PARAM) ? { read: "known" } : {})), undefined, waitMs);
    onJsonBody(ctx.res, (body) => ("error" in (body as object) ? body : { ...merge([{ device: deps.self(), answer: body as T }, ...answers], ctx), ...unheard }));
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
      return merged<{ hits: Array<{ messageId: string; at: number }> }>((all) => mergeSearch(all, Math.min(Math.max(asked, 1), 100)))(ctx, NOBODY);
    },
    usage: merged(mergeUsage),
    battery: merged(mergeBattery),
    daily: merged(mergeDaily),
    "bot-files": merged(mergeBotFiles),
    "bot-desktops": merged<ManagedVpsInventory>((all) => {
      const list = mergeBotDesktops(all);
      desktopOwners.clear();
      for (const desktop of list.instances) if (desktop.device) desktopOwners.set(desktop.name, desktop.device.id);
      return list;
    }, DESKTOPS_MS),
    "bot-desktop": async (ctx) => {
      const owner = desktopOwners.get(ctx.path.split("/").at(-2)!);
      return owner ? deps.forward(owner, ctx) : PASS;
    },
    "account-choices": accountChoices,

    "account-choice": async (ctx, holders) => {
      const holder = [...holders.values()][0] ?? deps.self().id;
      if (holder === deps.self().id) return accountChoicesAfter(ctx);
      const device = deps.others().find((one) => one.id === holder);
      if (!device?.online) return deps.forward(holder, ctx);
      const saved = await deps.ask(holder, ctx.method, ctx.path, await peekBody(ctx.req)).catch(() => null);
      if (!saved) return ctx.json(ctx.res, 503, { error: mayHaveGoneThrough(device.name) });
      if (saved.status !== 200) return relay(ctx, saved);
      return accountChoicesAfter(ctx, await deps.own(ctx, "GET", "/api/connectors/account-choices"));
    },

    "usage-csv": async (ctx) => {
      if (!deps.others().length) return PASS;
      const path = `${ctx.path}${ctx.url.search}`;
      const own = await deps.own(ctx, "GET", path);
      if (own.status !== 200) return relay(ctx, own);
      const { answers, missingDevices: missing } = await fromOthers(ctx, async (deviceId) => {
        const answer = await deps.ask(deviceId, "GET", path);
        return answer.status === 200 ? answer.bytes.toString("utf8") : null;
      });
      const csv = mergeCsv([{ device: deps.self(), answer: own.bytes.toString("utf8") }, ...answers]);
      const without = missing.length ? `-without-${missing.map(({ name }) => name.replace(/[^\w.-]+/g, "-")).join("-")}` : "";
      ctx.res.writeHead(200, { "content-type": own.type, "cache-control": "no-store", "content-disposition": `attachment; filename="usage${without}.csv"` });
      ctx.res.end(csv);
    },

    traces: async (ctx) => {
      if (!deps.others().length) return PASS;
      const offset = Number(ctx.url.searchParams.get("offset") ?? 0), limit = Number(ctx.url.searchParams.get("limit") ?? 50);
      if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > TRACES_PER_READ) return PASS;
      const query = new URL(pathOf(ctx), ctx.url).searchParams;
      const own = await firstRoots((path) => deps.own(ctx, "GET", path), query, offset + limit);
      if ("bytes" in own) return relay(ctx, own);
      const { answers, ...unheard } = await fromOthers(ctx, async (deviceId) => {
        const list = await firstRoots((path) => deps.ask(deviceId, "GET", path), query, offset + limit);
        return "bytes" in list ? null : list;
      }, pathOf(ctx, { without: ["offset", "limit"] }));
      return ctx.json(ctx.res, 200, { ...mergeTraces([{ device: deps.self(), answer: own }, ...answers], { offset, limit }), ...unheard });
    },

    trace: async (ctx) => {
      if (!deps.others().length) return PASS;
      const path = `${ctx.path}${ctx.url.search}`;
      const own = await deps.own(ctx, "GET", path);
      if (own.status !== 404) return relay(ctx, own);
      const { answers, missingDevices: missing } = await fromOthers(ctx, readJson<Json>(path));
      if (answers[0]) return ctx.json(ctx.res, 200, answers[0].answer);
      if (!missing.length) return relay(ctx, own);
      return ctx.json(ctx.res, 404, { error: `No device that answered has this trace. ${deps.others().filter((device) => missing.some(({ id }) => id === device.id)).map(whyNotOnline).join(" ")}` });
    },

    "device-move": async (ctx) => {
      const botId = decodeURIComponent(ctx.path.split("/").at(-1)!);
      if (ctx.method === "GET" && !moveAskedOf.has(botId) && holderOrSelf(botId) !== deps.self().id) {
        const own = await deps.own(ctx, "GET", ctx.path);
        if (own.status !== 200 || parsed(own).move) return relay(ctx, own);
      }
      const device = deviceFollowingMove(botId, ctx.method === "POST");
      return device === deps.self().id ? PASS : deps.forward(device, ctx);
    },

    presence: async (ctx) => {
      const { threadId } = await bodyOf(ctx.req);
      const holder = typeof threadId === "string" && ownerOrAdmin(ctx.auth) ? deps.threadElsewhere(threadId) : undefined;
      if (holder) void deps.ask(holder, ctx.method, ctx.path, await peekBody(ctx.req)).catch(() => {});
      return PASS;
    },

    "team-export": async (ctx, named) => {
      const body = await bodyOf(ctx.req, EXPORT_BYTES);
      if (body.kind === "library") return PASS;
      const holders = [...new Set(named.values())];
      if (holders.length > 1) return ctx.json(ctx.res, 409, { error: "Those bots live on different devices. Export each device's bots on their own." });
      if (holders[0] && holders[0] !== deps.self().id) return deps.forward(holders[0], ctx);
      const leftOut = holders.length ? [] : names(deps.others());
      onJsonBody(ctx.res, (answer) => (leftOut.length && !("error" in (answer as object)) ? { ...answer as object, missingDevices: leftOut } : answer));
      return PASS;
    },

    sections: async (ctx, holders) => changeSections(ctx, await bodyOf(ctx.req), holders, deps),
  } satisfies Record<string, Handler>;

  async function accountChoicesAfter(ctx: RouteContext, own?: DeviceAnswer): Promise<typeof PASS | void> {
    const read = { ...ctx, path: "/api/connectors/account-choices", url: new URL("/api/connectors/account-choices", ctx.url) };
    await accountChoices(read, NOBODY);
    return own ? ctx.json(ctx.res, 200, parsed(own)) : PASS;
  }
}

export type AnswerName = keyof ReturnType<typeof createAnswers>;
