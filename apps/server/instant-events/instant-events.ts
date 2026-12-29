import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { z } from "zod";

import type { InstantEvents } from "../../../packages/shared/instant-events.ts";
import type { EventReply } from "../app-actions/runner-protocol.ts";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute, type LinkRoute } from "../device-link/route.ts";
import { listChanged } from "../list-changes.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { tailscaleCli } from "../device-link/tailnet.ts";
import { closeFunnel, explainTailscaleFailure, openFunnel, tailscaleStatus, type TailscaleFailure } from "../tailscale.ts";
import { createEventReceiver, type SentRequest } from "./receiver.ts";

const EVERY_MS = 60_000;
const AWAY_MS = 3 * EVERY_MS;
const TRY_AGAIN_MS = 10_000;
const DELIVER_MS = 120_000;
const WAITING_MAX = 200;
const WAITING_MAX_EACH = 20;
const WAITING_MS = 3 * 24 * 60 * 60_000;
const WAITING_TRIES = 5;
const WAITING_AGAIN_MS = 15 * EVERY_MS;
const ANSWERED_KEPT = 1_000;

const viewSchema = z.object({ on: z.boolean(), address: z.string().nullable(), allowAt: z.string().nullable(), trouble: z.string().nullable(), backAt: z.number() });
const sentSchema = z.object({ method: z.string(), headers: z.record(z.string(), z.string()), query: z.record(z.string(), z.string()), body: z.string() });
const replySchema = z.object({ status: z.number().int().min(200).max(599), headers: z.record(z.string(), z.string()).optional(), body: z.unknown().optional() });
const switchSchema = z.strictObject({ on: z.boolean() });
const stateSchema = z.object({ on: z.boolean().default(false), funnelMayBeOpen: z.boolean().default(false), paths: z.record(z.string(), z.string()).default({}) });
const waitingSchema = z.object({ id: z.string(), token: z.string(), at: z.number(), sent: sentSchema });

const viewRoute = linkRoute("instant-events", z.object({}), viewSchema);
const switchRoute = linkRoute("instant-events-switch", switchSchema, viewSchema);
const pathRoute = linkRoute("instant-events-path", z.object({ token: z.string().regex(/^[0-9a-f]{64}$/u), open: z.boolean() }), z.object({}));
export const arrivedRoute = linkRoute("instant-events-arrived", z.object({ id: z.string(), token: z.string(), sent: sentSchema }), replySchema);

type Reached = Omit<InstantEvents, "backAt">;
const asShown = ({ on, address, allowAt, trouble }: Reached) => JSON.stringify([on, address, allowAt, trouble]);
const OFF: Reached = { on: false, address: null, allowAt: null, trouble: null };

export interface InstantEventsDeps {
  dataDir: string;
  port: number;
  link: Pick<DeviceLink, "id" | "call" | "handle" | "devices" | "hasLeft">;
  home(): string | null;
  arrived(token: string, sent: SentRequest): Promise<EventReply>;
  onChange(): void;
  onTick(): void;
}

const statusOf = (error: unknown) => error instanceof DeviceLinkError ? error.status : 500;
const appFailed = (error: Error) => error instanceof DeviceLinkError ? error : new DeviceLinkError(500, error.message);
const isAway = (error: unknown) => [403, 404, 503, 504].includes(statusOf(error));
const isGone = (error: unknown) => statusOf(error) === 410;

export function startInstantEvents(deps: InstantEventsDeps) {
  const { link } = deps, cli = tailscaleCli(deps.dataDir);
  const tailscale = () => tailscaleStatus(cli ? [cli] : []);
  const file = join(deps.dataDir, "instant-events.json"), waitingFolder = join(deps.dataDir, "instant-events-waiting");
  const state = readSavedStateOrEmpty(file, stateSchema, stateSchema.parse({}));
  const save = () => writeFileAtomic(file, JSON.stringify(state), { mode: 0o600 });
  let here: Reached = { ...OFF, on: state.on }, backAt = Date.now(), tickedAt = backAt;
  const hereNow = (): InstantEvents => ({ ...here, backAt });
  let known = hereNow(), receiver: Server | null = null, triedAt = 0, opening: Promise<void> | null = null, switching: Promise<void> = Promise.resolve(), wasOnline = true;
  const tries = new Map<string, { times: number; next: number }>(), answered = new Map<string, Promise<EventReply>>();
  const missed = () => { backAt = Date.now(); };

  const isHome = () => (deps.home() ?? link.id) === link.id;

  function atHome<In extends z.ZodType, Out extends z.ZodType>(route: LinkRoute<In, Out>, handle: (input: z.output<In>, from: string) => Promise<z.input<Out> & z.output<Out>>) {
    link.handle(route, async (input, caller) => {
      if (!isHome()) throw new DeviceLinkError(409, "This device is not Home.");
      return handle(input, caller.id);
    });
    return (input: z.output<In>): Promise<z.output<Out>> => isHome() ? handle(input, link.id) : link.call(deps.home()!, route, input as z.input<In>);
  }

  async function listen(): Promise<void> {
    if (receiver) return;
    const server = createEventReceiver({ known: (token) => Object.hasOwn(state.paths, token), deliver, missed });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(deps.port, "127.0.0.1", resolve); });
    receiver = server;
  }

  function whyNot(failure: TailscaleFailure): string {
    const name = link.devices().find((device) => device.self)?.name ?? "this computer";
    if (failure === "not-installed") return `Apps reach Tako through Tailscale, and it isn't installed on ${name}. Get it at tailscale.com/download, sign in, then try again.`;
    if (failure === "not-logged-in") return `Apps reach Tako through Tailscale, and it isn't signed in on ${name}. Sign in there, then try again.`;
    if (failure === "not-running") return `Apps reach Tako through Tailscale, and it isn't running on ${name}. Start it there, then try again.`;
    return `Apps reach Tako through Tailscale on ${name}, and that didn't work: ${explainTailscaleFailure(failure)}`;
  }

  async function reach(): Promise<Omit<Reached, "on">> {
    const nowhere = { address: null, allowAt: null, trouble: null };
    try {
      await listen();
    } catch (error) {
      return { ...nowhere, trouble: `Tako couldn't listen for the apps: ${(error as Error).message}` };
    }
    state.funnelMayBeOpen = true;
    save();
    const found = await tailscale();
    const opened = "status" in found ? await openFunnel(found.status, deps.port) : found;
    if ("failure" in opened) return { ...nowhere, trouble: whyNot(opened.failure) };
    if ("taken" in opened) return { ...nowhere, trouble: "Another program on this computer already uses the Tailscale address that apps would call (port 8443)." };
    return { ...nowhere, ...opened };
  }

  function inTurn(work: () => Promise<void>): Promise<void> {
    const done = switching.then(work);
    switching = done.catch(() => {});
    return done;
  }

  function open(): Promise<void> {
    triedAt = Date.now();
    return opening ??= inTurn(async () => { if (state.on) here = { on: true, ...await reach() }; }).finally(() => { opening = null; });
  }

  const close = () => inTurn(async () => {
    if (isHome() && state.on) return;
    here = OFF;
    receiver?.close();
    receiver?.closeAllConnections();
    receiver = null;
    const found = await tailscale();
    if (!("status" in found) || !await closeFunnel(found.status, deps.port)) return;
    state.funnelMayBeOpen = false;
    save();
  });

  const viewAtHome = atHome(viewRoute, async () => {
    if (state.on && !here.address && Date.now() - triedAt > TRY_AGAIN_MS) await open();
    return hereNow();
  });
  const switchAtHome = atHome(switchRoute, async ({ on }) => {
    state.on = on;
    save();
    if (on) await open(); else await close();
    if (on && here.trouble) {
      const { trouble } = here;
      state.on = false;
      save();
      await close();
      throw new DeviceLinkError(409, trouble);
    }
    return hereNow();
  });
  const pathAtHome = atHome(pathRoute, async ({ token, open }, from) => {
    if (open) state.paths[token] = from;
    else if (state.paths[token] === from) delete state.paths[token];
    save();
    return {};
  });
  function arrivedHere(id: string, token: string, sent: SentRequest): Promise<EventReply> {
    const before = answered.get(id);
    if (before) return before;
    const answer = deps.arrived(token, sent).then((reply) => replySchema.parse(reply)).catch((error: Error) => {
      answered.delete(id);
      throw appFailed(error);
    });
    answered.set(id, answer);
    if (answered.size > ANSWERED_KEPT) answered.delete(answered.keys().next().value!);
    return answer;
  }
  link.handle(arrivedRoute, async ({ id, token, sent }) => arrivedHere(id, token, sent));

  const handOver = (id: string, token: string, sent: SentRequest): Promise<EventReply> => {
    const device = state.paths[token]!;
    return device === link.id ? arrivedHere(id, token, sent) : link.call(device, arrivedRoute, { id, token, sent }, { timeoutMs: DELIVER_MS });
  };

  function forgetPath(token: string): EventReply {
    delete state.paths[token];
    save();
    return { status: 404 };
  }

  function waitingNames(): string[] {
    try { return readdirSync(waitingFolder).sort(); } catch { return []; }
  }

  function readWaiting(path: string): z.output<typeof waitingSchema> | undefined {
    try { return waitingSchema.parse(JSON.parse(readFileSync(path, "utf8"))); } catch { return undefined; }
  }

  async function deliver(token: string, sent: SentRequest): Promise<EventReply> {
    const id = randomUUID();
    try {
      return await handOver(id, token, sent);
    } catch (error) {
      if (isGone(error)) return forgetPath(token);
      if (!isAway(error)) throw error;
      mkdirSync(waitingFolder, { recursive: true, mode: 0o700 });
      const waiting = waitingNames();
      if (waiting.length >= WAITING_MAX || waiting.filter((name) => name.includes(token)).length >= WAITING_MAX_EACH) {
        missed();
        return { status: 503 };
      }
      const at = Date.now();
      writeFileAtomic(join(waitingFolder, `${at}-${token}-${id}.json`), JSON.stringify({ id, token, at, sent }), { mode: 0o600 });
      return { status: 202 };
    }
  }

  async function passOnWaiting(): Promise<void> {
    const away = new Set<string>();
    for (const [token, device] of Object.entries(state.paths)) if (isHome() && device !== link.id && link.hasLeft(device)) forgetPath(token);
    for (const name of waitingNames()) {
      const path = join(waitingFolder, name), waiting = readWaiting(path), device = waiting && state.paths[waiting.token];
      if (device && Date.now() - waiting.at < WAITING_MS) {
        const { times, next } = tries.get(name) ?? { times: 0, next: 0 };
        if (!isHome() || away.has(device) || Date.now() < next) continue;
        try {
          await handOver(waiting.id, waiting.token, waiting.sent);
        } catch (error) {
          if (!isGone(error)) {
            if (isAway(error)) away.add(device);
            else tries.set(name, { times: times + 1, next: times + 1 < WAITING_TRIES ? 0 : Date.now() + WAITING_AGAIN_MS });
            if (times + 1 === WAITING_TRIES && !isAway(error)) missed();
            continue;
          }
          forgetPath(waiting.token);
        }
      } else if (device || !waiting) missed();
      tries.delete(name);
      rmSync(path, { force: true });
    }
  }

  async function view(): Promise<InstantEvents> {
    const next = await viewAtHome({});
    keep(next);
    return next;
  }

  async function turn(on: boolean): Promise<InstantEvents> {
    const next = await switchAtHome({ on });
    keep(next);
    return next;
  }

  function keep(next: InstantEvents): void {
    const changed = next.on !== known.on || next.address !== known.address;
    if (asShown(next) !== asShown(known)) listChanged("instant-events");
    known = next;
    if (!isHome() && state.on !== next.on) { state.on = next.on; save(); }
    if (changed) deps.onChange();
  }

  async function noticeOutage(): Promise<void> {
    const found = await tailscale(), isOnline = "status" in found && found.status.online;
    if (isOnline && !wasOnline) missed();
    wasOnline = isOnline;
  }

  async function tick(): Promise<void> {
    if (Date.now() - tickedAt > AWAY_MS) missed();
    tickedAt = Date.now();
    if (isHome() && state.on) await noticeOutage();
    if (state.funnelMayBeOpen && !(isHome() && state.on)) await close();
    await view().catch(() => {});
    await passOnWaiting();
    deps.onTick();
  }

  const loop = async (): Promise<void> => {
    await tick().catch((error: unknown) => console.warn(`instant events: ${(error as Error).message}`));
    setTimeout(() => void loop(), EVERY_MS).unref();
  };
  void loop();

  const routes: RouteHandler = async ({ req, res, path, method, json, readBody }) => {
    if (path !== "/api/instant-events") return PASS;
    if (method !== "GET" && method !== "PUT") return json(res, 405, { error: "method not allowed" });
    try {
      if (method === "GET") return json(res, 200, await view());
      const asked = switchSchema.safeParse(await readBody(req, 4_096));
      if (!asked.success) return json(res, 400, { error: "send {on}" });
      return json(res, 200, await turn(asked.data.on));
    } catch (error) {
      return json(res, statusOf(error), { error: (error as Error).message });
    }
  };

  return {
    routes, view, turn, tick,
    known: () => known,
    path: (token: string, open: boolean) => pathAtHome({ token, open }),
    stop: () => { receiver?.close(); },
  };
}

export type InstantEventsHost = ReturnType<typeof startInstantEvents>;
