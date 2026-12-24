import { request, type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream";
import { z } from "zod";

import type { NotificationLogEntry } from "../../../packages/shared/notification.ts";
import type { BotQueuedMessages } from "../../../packages/shared/wire.ts";
import type { DeviceLink, RawHandler } from "../device-link/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { pushedFrame } from "../mobile/pushed-to.ts";
import { LINK_PERSON_HEADER } from "../request-auth.ts";

export const OWN_ONLY_HEADER = "x-dusk-own-only";
export const THREAD_ROUTED_HEADER = "x-dusk-thread-routed";
export const LIVES_ON_HEADER = "x-dusk-lives-on";
export const RELAYED_FIELD = "relayedFrom";

export const appRequest = linkRoute("app-request",
  z.object({ method: z.string().regex(/^[A-Z]+$/), path: z.string().regex(/^\/api\//), type: z.string().optional(), body: z.string().optional() }),
  z.object({ status: z.number().int(), type: z.string(), body: z.string() }));

const frame = z.object({ n: z.number().int(), payload: z.record(z.string(), z.unknown()) });
const unheardNotification = z.object({ notification: z.custom<NotificationLogEntry>(), pushedTo: z.array(z.string()).optional() });
export const appEvents = linkRoute("app-events",
  z.object({ stream: z.string().nullable(), after: z.number().int(), waitMs: z.number().int().min(0).max(20_000), heardUntil: z.number().optional() }),
  z.object({ stream: z.string(), reset: z.boolean(), last: z.number().int(), frames: z.array(frame), heardUntil: z.number().optional(), unheard: z.array(unheardNotification).optional() }));

export const EXPORTS_CHOSEN_BOTS = "exports-chosen-bots";
export const MOVES_WHOLE_BOTS = "moves-all-places-of-bots";
export const KEEPS_DESIGNS = "keeps-designs";
export const ONE_SKILL_LIST = "one-skill-list";
const appFeatures = linkRoute("app-features", z.object({}), z.object({ features: z.array(z.string()) }));

export async function deviceSupports(link: Pick<DeviceLink, "call">, deviceId: string, feature: string, timeoutMs: number): Promise<boolean> {
  try {
    return (await link.call(deviceId, appFeatures, {}, { timeoutMs })).features.includes(feature);
  } catch (error) {
    if (error instanceof DeviceLinkError && error.status === 404) return false;
    throw error;
  }
}

export const APP_STREAM = "app-stream";
export const APP_DID_NOT_ANSWER = "This device's app did not answer.";
const METHOD_HEADER = "x-dusk-method";
const PATH_HEADER = "x-dusk-path";
const PERSON_HEADER = "x-dusk-person";
const PASSED_ON = ["content-length", "range", "if-none-match"] as const;
const HOP_BY_HOP = new Set(["connection", "keep-alive", "transfer-encoding"]);

const KEPT_FRAMES = 2_000;
const IDLE_CLOSE_MS = 60_000;

export interface Loopback {
  port: number;
  ownerToken: () => string | undefined;
  personToken: string;
}

function headersFor(own: Loopback, type?: string, threadRouted = false, person = false): Record<string, string> {
  const token = own.ownerToken();
  return { host: `127.0.0.1:${own.port}`, [OWN_ONLY_HEADER]: "1", ...(threadRouted ? { [THREAD_ROUTED_HEADER]: "1" } : {}), ...(person ? { [LINK_PERSON_HEADER]: own.personToken } : {}), ...(type ? { "content-type": type } : {}), ...(token ? { "x-dusk-desktop-owner": token } : {}) };
}

function passedOn(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  return Object.fromEntries(PASSED_ON.flatMap((name) => headers[name] === undefined ? [] : [[name, headers[name]]]));
}

export function appStreamRequest(method: string, path: string, from: IncomingHttpHeaders, person = false): OutgoingHttpHeaders {
  return { [METHOD_HEADER]: method, [PATH_HEADER]: path, ...(person ? { [PERSON_HEADER]: "1" } : {}), ...(from["content-type"] ? { "content-type": from["content-type"] } : {}), ...passedOn(from) };
}

export function relayAnswer(answer: IncomingMessage, res: ServerResponse): void {
  if (res.destroyed) return void answer.destroy();
  res.writeHead(answer.statusCode ?? 502, Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !HOP_BY_HOP.has(name))));
  pipeline(answer, res, () => {});
}

function ownStream(own: Loopback): RawHandler {
  return (req, res) => {
    const method = String(req.headers[METHOD_HEADER]);
    const path = String(req.headers[PATH_HEADER]);
    if (!/^[A-Z]+$/.test(method) || !path.startsWith("/api/")) {
      req.resume();
      res.writeHead(400, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "Send the method and an /api/ path." }));
    }
    const type = req.headers["content-type"];
    const out = request({ host: "127.0.0.1", port: own.port, path, method, headers: { ...headersFor(own, type, false, req.headers[PERSON_HEADER] === "1"), ...passedOn(req.headers) } }, (answer) => relayAnswer(answer, res));
    out.on("error", () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: APP_DID_NOT_ANSWER }));
    });
    pipeline(req, out, () => {});
  };
}

export function ownRequest(own: Loopback, input: z.output<typeof appRequest.input>, threadRouted = false, person = false): Promise<z.input<typeof appRequest.output> & { livesOn?: string }> {
  const body = input.body === undefined ? undefined : Buffer.from(input.body, "base64");
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: own.port, path: input.path, method: input.method, headers: headersFor(own, input.type, threadRouted, person) }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode ?? 502, type: String(res.headers["content-type"] ?? "application/json"), body: Buffer.concat(chunks).toString("base64"), livesOn: res.headers[LIVES_ON_HEADER] as string | undefined }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function unreadNotifications(own: Loopback, after: number, until: number): Promise<z.input<typeof unheardNotification>[]> {
  const answer = await ownRequest(own, { method: "GET", path: "/api/notifications" });
  const { notifications } = JSON.parse(Buffer.from(answer.body, "base64").toString("utf8")) as { notifications: NotificationLogEntry[] };
  return notifications.filter(({ read, at }) => !read && at > after && at <= until).reverse().map((notification) => ({ notification, ...pushedFrame(notification) }));
}

function ownFrames(own: Loopback, ownQueues: () => BotQueuedMessages) {
  const stream = randomUUID();
  const frames: z.output<typeof frame>[] = [];
  const waiting = new Set<() => void>();
  let next = 0;
  let lastPoll = 0;
  let open: ReturnType<typeof request> | null = null;
  let opening = Promise.resolve();

  const add = (payload: Record<string, unknown>) => {
    if (payload.kind === "hello" || payload.kind === "ping" || payload[RELAYED_FIELD]) return;
    frames.push({ n: ++next, payload: payload.kind === "bot.queued" ? { ...payload, queues: ownQueues() } : payload });
    if (frames.length > KEPT_FRAMES) frames.shift();
    for (const wake of waiting) wake();
  };

  const connect = () => new Promise<void>((opened) => {
    let buffered = "";
    const req = request({ host: "127.0.0.1", port: own.port, path: "/api/events?screens=off", headers: headersFor(own) }, (res) => {
      opened();
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffered += chunk;
        let end: number;
        while ((end = buffered.indexOf("\n\n")) >= 0) {
          const data = buffered.slice(0, end).split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
          buffered = buffered.slice(end + 2);
          try { if (data) add(JSON.parse(data) as Record<string, unknown>); } catch {}
        }
      });
      res.on("close", () => { if (open === req) open = null; });
    });
    req.on("error", () => {
      if (open === req) open = null;
      opened();
    });
    req.end();
    open = req;
  });

  setInterval(() => {
    if (open && Date.now() - lastPoll > IDLE_CLOSE_MS) {
      open.destroy();
      open = null;
    }
  }, IDLE_CLOSE_MS).unref();

  return async ({ stream: theirs, after, waitMs, heardUntil }: z.output<typeof appEvents.input>): Promise<z.input<typeof appEvents.output>> => {
    lastPoll = Date.now();
    const reset = theirs !== stream || !open || (frames.length > 0 && frames[0]!.n > after + 1);
    if (!open) opening = connect();
    await opening;
    if (reset) {
      const last = next;
      const now = Date.now();
      return { stream, reset: true, last, frames: [], heardUntil: now, unheard: heardUntil === undefined ? [] : await unreadNotifications(own, heardUntil, now) };
    }
    if (next <= after) {
      await new Promise<void>((resolve) => {
        const wake = () => { waiting.delete(wake); clearTimeout(timer); resolve(); };
        const timer = setTimeout(wake, waitMs);
        waiting.add(wake);
      });
    }
    return { stream, reset: false, last: next, frames: frames.filter((entry) => entry.n > after), heardUntil: Date.now() };
  };
}

export function serveOwnApp(link: DeviceLink, own: Loopback, ownQueues: () => BotQueuedMessages): void {
  link.handle(appRequest, (input) => ownRequest(own, input));
  link.handle(appFeatures, async () => ({ features: [EXPORTS_CHOSEN_BOTS, MOVES_WHOLE_BOTS, KEEPS_DESIGNS, ONE_SKILL_LIST] }));
  link.handle(appEvents, ownFrames(own, ownQueues));
  link.handleRawRequest(APP_STREAM, ownStream(own));
}
