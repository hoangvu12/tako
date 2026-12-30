import { request, type ClientRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from "node:http";
import { addAbortSignal, pipeline, type Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { join } from "node:path";
import { createGunzip } from "node:zlib";
import { z } from "zod";

import { isoSecond, lastSeen, type DeviceSettings, type DevicesView, type WireDevice } from "../../../packages/shared/device-link.ts";
import { environmentLabel } from "../environment.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import { json, readBody } from "../harness/http.ts";
import { gzipTunnelReplies } from "../harness/tunnel-gzip.ts";
import { listChanged } from "../list-changes.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import { DeviceLinkError, deviceIdentity, deviceSettings, linkRoute, webAddresses, type LinkCaller, type LinkRoute, type WebAddresses } from "./route.ts";
import { linkPort } from "./link-port.ts";
import { createOwnerGate } from "./owner-gate.ts";
import { NO_ANSWER, readTailnet, tailnetUserOf, tailscaleCli, type Tailnet, type TailnetNode } from "./tailnet.ts";
import { tailnetListener } from "./tailnet-listener.ts";

const REFRESH_MS = 3_000;
const PROBE_MS = 2_000;
export const OFFLINE_WITHIN_MS = REFRESH_MS + PROBE_MS;
const SILENT_IS_AWAY_AFTER_MS = 2 * OFFLINE_WITHIN_MS;
const SEEN_SAVE_MS = 60_000;
const GONE_AFTER_MS = 60 * 60_000;
const UNWATCHED_MS = 5 * 60_000;
const CALLER_HEADER = "x-tako-device";
const RECIPIENT_HEADER = "x-tako-for-device";
export const NO_SUCH_ROUTE = "No such device link route.";
const NOT_THE_RECIPIENT = 421;

const identity = linkRoute("identity", z.object({}), deviceIdentity);
const settings = linkRoute("device-settings", deviceSettings, deviceIdentity);

const savedSchema = z.object({
  self: z.object({ name: z.string().optional(), tailscaleName: z.string().optional(), alwaysOn: z.boolean().optional() }).default({}),
  peers: z.record(z.string(), z.object({ name: z.string(), alwaysOn: z.boolean(), address: z.string().optional(), platform: z.string().optional(), lastSeenAt: z.string().optional(), left: z.boolean().optional(), webAddresses: webAddresses.optional() })).default({}),
});

interface Recipient { address: string; name: string; id?: string }
type Handler = (input: unknown, caller: LinkCaller) => Promise<unknown>;
export type RawHandler = (req: IncomingMessage, res: ServerResponse, caller: LinkCaller) => void;
const STREAM_IDLE_MS = 30_000;
/** Node ends a request whose body is still coming after five minutes unless told otherwise; a call's sound lasts as long as the call. https://nodejs.org/api/http.html#serverrequesttimeout */
const NO_REQUEST_TIMEOUT = 0;
const LINK_BODY_MAX = 8_000_000;

export interface DeviceLink {
  readonly id: string;
  readonly name: string;
  devices(): WireDevice[];
  readonly firstLook: Promise<void>;
  webAddresses(): WebAddresses;
  hasLeft(deviceId: string): boolean;
  onLeftChanged(listener: () => void): void;
  call<In extends z.ZodType, Out extends z.ZodType>(deviceId: string, route: LinkRoute<In, Out>, input: z.input<In>, options?: { timeoutMs?: number }): Promise<z.output<Out>>;
  handle<In extends z.ZodType, Out extends z.ZodType>(route: LinkRoute<In, Out>, handler: (input: z.output<In>, caller: LinkCaller) => Promise<z.input<Out>>): void;
  rawRequest(deviceId: string, name: string, request: { headers: OutgoingHttpHeaders; body?: Readable }): Promise<IncomingMessage>;
  handleRawRequest(name: string, handler: RawHandler): void;
  routes: RouteHandler;
  stop(): Promise<void>;
}

export const onlineNow = (devices: readonly WireDevice[]) =>
  `Online now: ${devices.filter((one) => one.online).map((one) => one.self ? `${one.name} (this device)` : one.name).join(", ")}.`;

export function deviceNamed(devices: readonly WireDevice[], wanted: string): WireDevice | undefined {
  const key = wanted.trim(), byId = devices.find((one) => one.id === key);
  if (byId) return byId;
  const [first, ...others] = devices.filter((one) => one.name.trim().toLowerCase() === key.toLowerCase());
  if (!others.length) return first;
  const which = [first!, ...others].map((one) => `${one.id} (${one.self ? "this device" : one.online ? "online" : offlineState(one)})`).join(", ");
  throw new DeviceLinkError(409, `The person has ${others.length + 1} computers named "${first!.name}". Ask them which one they mean, then give its id instead of the name: ${which}.`);
}

export function onlineDevice(link: Pick<DeviceLink, "devices">, wanted: string) {
  const devices = link.devices(), device = deviceNamed(devices, wanted);
  const online = onlineNow(devices);
  if (!device) return new DeviceLinkError(404, `No device is named "${wanted.trim()}". ${online}`);
  if (!device.online) return new DeviceLinkError(503, `${whyNotOnline(device)} ${online}`);
  return device;
}

export function whyNotOnline(device: Pick<WireDevice, "name" | "unreachablePort" | "lastSeenAt">): string {
  return device.unreachablePort === undefined ? `${device.name} is offline${device.lastSeenAt ? ` (${lastSeen(device.lastSeenAt)})` : ""}.`
    : `${device.name} is on, but Tako there can't be reached on port ${device.unreachablePort}; its firewall may be blocking it.`;
}

export function offlineState(device: Pick<WireDevice, "name" | "unreachablePort" | "lastSeenAt">): string {
  if (device.unreachablePort !== undefined) return `unreachable: ${whyNotOnline(device)}`;
  return device.lastSeenAt ? `offline (${lastSeen(device.lastSeenAt)})` : "offline";
}

const ipv4 = (address: string | undefined) => (address ?? "").replace(/^::ffff:/, "");

const loadSaved = (file: string): z.infer<typeof savedSchema> => readSavedStateOrEmpty(file, savedSchema, savedSchema.parse({}));

const timedOut = (error: unknown) => error instanceof Error && error.name === "AbortError";

async function answerBody(res: IncomingMessage, bytes: Buffer, signal: AbortSignal): Promise<unknown> {
  try {
    return JSON.parse(res.headers["content-encoding"] === "gzip" ? await text(addAbortSignal(signal, createGunzip()).end(bytes)) : bytes.toString("utf8"));
  } catch (error) {
    if (timedOut(error)) throw error;
    return null;
  }
}

function errorText(body: unknown): string | null {
  const error = body && typeof body === "object" ? Reflect.get(body, "error") : undefined;
  return typeof error === "string" ? error : null;
}

export function startDeviceLink(deps: { dataDir: string; id: string; headless: boolean; home(): string | null; webAddresses(): WebAddresses; onTailnetAddress: (address: string) => void }): DeviceLink {
  const { id } = deps;
  const cli = tailscaleCli(deps.dataDir);
  const port = linkPort();
  const file = join(deps.dataDir, "devices.json");
  const saved = loadSaved(file);
  const handlers = new Map<string, { input: z.ZodType; handler: Handler }>();
  const rawHandlers = new Map<string, RawHandler>();
  const gate = createOwnerGate({ userOf: async (address) => (cli ? await tailnetUserOf(cli, address) : null) });
  let tailnet: Tailnet | null = null;
  let tailscaleMissedOne = false;
  let online = new Set<string>();
  let unreachable = new Set<string>();
  const missedOne = new Set<string>();
  const seenAt = new Map<string, string>();
  const missingSince = new Map<string, number>();
  const leftListeners = new Set<() => void>();
  const missingClock = () => Date.now();
  let watchedAt = missingClock();
  const seenNow = (peerId: string) => seenAt.set(peerId, isoSecond(Date.now()));

  const listener = tailnetListener("device link", port, gzipTunnelReplies((req, res) => void serve(req, res)), { requestTimeout: NO_REQUEST_TIMEOUT });
  const save = () => writeFileAtomicIfChanged(file, `${JSON.stringify(saved, null, 2)}\n`);
  const selfIdentity = () => ({ id, name: saved.self.name ?? saved.self.tailscaleName ?? environmentLabel(), alwaysOn: saved.self.alwaysOn ?? deps.headless, platform: process.platform });
  const applySelf = (change: DeviceSettings) => {
    Object.assign(saved.self, change);
    save();
    announceDevices();
    return selfIdentity();
  };

  const hasLeft = (deviceId: string) => saved.peers[deviceId]?.left === true && deviceId !== deps.home();
  const everyoneLeft = () => Object.keys(saved.peers).filter(hasLeft).join();
  let announcedLeft = everyoneLeft();

  const devices = (): WireDevice[] => [
    { ...selfIdentity(), online: true, self: true },
    ...Object.entries(saved.peers)
      .filter(([peerId]) => !hasLeft(peerId))
      .map(([peerId, peer]) => ({
        id: peerId, name: peer.name, alwaysOn: peer.alwaysOn, ...(peer.platform ? { platform: peer.platform } : {}), online: online.has(peerId),
        lastSeenAt: seenAt.get(peerId) ?? peer.lastSeenAt,
        ...(unreachable.has(peerId) ? { unreachablePort: port } : {}), self: false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ];

  const view = (): DevicesView => ({ tailnet: tailnet !== null, devices: devices() });
  const asShown = () => JSON.stringify(view(), (key, value) => (key === "lastSeenAt" ? undefined : value));
  let announcedDevices = asShown();
  function announceDevices(): void {
    const shown = asShown();
    if (shown === announcedDevices) return;
    announcedDevices = shown;
    listChanged("devices");
  }

  async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.origin !== undefined) return json(res, 403, { error: "The device link answers only Tako's own programs." });
    const address = ipv4(req.socket.remoteAddress);
    const ownAddress = ipv4(req.socket.localAddress);
    if (!await gate.mayCall(address)) return json(res, 403, { error: "Only the owner's own devices may call this device." });
    const caller = req.headers[CALLER_HEADER];
    res.once("close", gate.incoming(address, typeof caller === "string" ? caller : undefined, () => req.socket.destroy()));
    if (req.headers[RECIPIENT_HEADER] !== undefined && req.headers[RECIPIENT_HEADER] !== id) return json(res, NOT_THE_RECIPIENT, { error: "This request is for another device." });
    const name = /^\/link\/([\w-]+)$/.exec(new URL(req.url ?? "/", "http://link").pathname)?.[1];
    const entry = name && req.method === "POST" ? handlers.get(name) ?? rawHandlers.get(name) : undefined;
    if (!entry) return json(res, 404, { error: NO_SUCH_ROUTE });
    if (typeof caller !== "string" || !caller) return json(res, 400, { error: `Send the calling device's id in ${CALLER_HEADER}.` });
    if (typeof entry === "function") return entry(req, res, { id: caller, address, ownAddress });
    const answer = await answerFrom(entry, () => readBody(req, LINK_BODY_MAX), { id: caller, address, ownAddress });
    json(res, answer.status, answer.body);
  }

  async function answerFrom({ input: expected, handler }: { input: z.ZodType; handler: Handler }, body: () => Promise<unknown>, caller: LinkCaller): Promise<{ status: number; body: unknown }> {
    try {
      const input = expected.safeParse(await body());
      if (!input.success) return { status: 400, body: { error: `${saved.peers[caller.id]?.name ?? "The calling device"} and ${selfIdentity().name} run different versions of Tako. Update Tako on both, then try again.` } };
      return { status: 200, body: await handler(input.data, caller) };
    } catch (error) {
      const status = error instanceof DeviceLinkError ? error.status : Number(Reflect.get(Object(error), "status")) || 500;
      return { status, body: { error: error instanceof Error ? error.message : String(error) } };
    }
  }

  function answerHere(route: string, input: unknown): Promise<{ status: number; body: unknown }> {
    const entry = handlers.get(route), address = tailnet?.self.address ?? "";
    if (!entry) throw new DeviceLinkError(404, NO_SUCH_ROUTE);
    return answerFrom(entry, async () => input, { id, address, ownAddress: address });
  }

  function openRequest(to: Recipient, route: string, options: { headers: OutgoingHttpHeaders; signal?: AbortSignal }): ClientRequest {
    const standing = gate.listed(to.address);
    if (standing !== "owner") throw new DeviceLinkError(503, `${to.name} is ${standing === "unknown" ? "not in this device's Tailscale list" : "signed in to another Tailscale account"}.`);
    const req = request({ host: to.address, port, path: `/link/${route}`, method: "POST", localAddress: tailnet?.self.address, ...options, headers: { ...options.headers, [CALLER_HEADER]: id, ...(to.id ? { [RECIPIENT_HEADER]: to.id } : {}) } });
    req.once("close", gate.outgoing(to.address, to.id, () => req.destroy()));
    return req;
  }

  async function send(to: Recipient, route: string, input: unknown, timeoutMs: number): Promise<{ status: number; body: unknown }> {
    const data = JSON.stringify(input);
    const signal = AbortSignal.timeout(timeoutMs);
    const req = openRequest(to, route, { signal, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(data), "accept-encoding": "gzip" } });
    return new Promise((resolve, reject) => {
      req.on("response", (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () => {
          answerBody(res, Buffer.concat(chunks), signal).then((body) => resolve({ status: res.statusCode ?? 0, body }), reject);
        });
      });
      req.on("error", reject);
      req.end(data);
    });
  }

  async function whoAnswers(to: { address: string; name: string }, timeoutMs = PROBE_MS): Promise<z.infer<typeof deviceIdentity> | null> {
    const answer = await send(to, identity.name, {}, timeoutMs);
    const them = deviceIdentity.safeParse(answer.body);
    if (answer.status !== 200 || !them.success) return null;
    gate.answered(to.address, them.data);
    for (const [peerId, peer] of Object.entries(saved.peers)) {
      if (peerId === them.data.id || peer.address !== to.address) continue;
      delete peer.address;
      online.delete(peerId);
    }
    return them.data;
  }

  async function sureItIs(to: Required<Recipient>, timeoutMs: number): Promise<void> {
    if ((to.id === id && to.address === tailnet?.self.address) || gate.surelyReaches(to.address, to.id)) return;
    const them = await whoAnswers({ address: to.address, name: to.name }, online.has(to.id) ? Math.min(timeoutMs, SILENT_IS_AWAY_AFTER_MS) : PROBE_MS).catch((error: unknown) => {
      throw error instanceof DeviceLinkError ? error : new DeviceLinkError(503, noAnswerFrom(to));
    });
    if (them?.id !== to.id) throw notThere(to);
  }
  const noAnswerFrom = ({ id: deviceId, name }: Recipient) => {
    const device = devices().find((one) => one.id === deviceId);
    return device && !device.online ? whyNotOnline(device) : `${name} did not answer.`;
  };
  const notThere = (to: Recipient) => new DeviceLinkError(503, noAnswerFrom(to));

  function reach(deviceId: string): Required<Recipient> {
    const peer = saved.peers[deviceId];
    if (deviceId !== id && (!peer || hasLeft(deviceId))) throw new DeviceLinkError(404, "No such device.");
    const address = deviceId === id ? tailnet?.self.address : peer?.address;
    const name = peer?.name ?? selfIdentity().name;
    if (!tailnet) throw new DeviceLinkError(503, "Tailscale is not running on this device.");
    if (!address) throw notThere({ address: "", name, id: deviceId });
    return { address, name, id: deviceId };
  }

  async function rawRequest(deviceId: string, route: string, out: { headers: OutgoingHttpHeaders; body?: Readable }): Promise<IncomingMessage> {
    const to = reach(deviceId);
    await sureItIs(to, STREAM_IDLE_MS);
    const req = openRequest(to, route, { headers: out.headers });
    return new Promise((resolve, reject) => {
      req.on("response", (res) => {
        if (res.statusCode !== NOT_THE_RECIPIENT) return resolve(res);
        gate.doubt(to.address);
        res.resume();
        reject(notThere(to));
      });
      req.setTimeout(STREAM_IDLE_MS, () => req.destroy());
      req.on("error", (error: NodeJS.ErrnoException) => reject(new DeviceLinkError(error.syscall === "connect" ? 503 : 504, `${to.name} did not answer.`)));
      if (out.body) pipeline(out.body, req, () => {});
      else req.end();
    });
  }

  async function askPeer(to: Required<Recipient>, route: string, input: unknown, timeoutMs: number): Promise<{ status: number; body: unknown }> {
    await sureItIs(to, timeoutMs);
    let answer: { status: number; body: unknown };
    try {
      answer = await send(to, route, input, timeoutMs);
    } catch (error) {
      if (error instanceof DeviceLinkError) throw error;
      gate.doubt(to.address);
      throw new DeviceLinkError(504, noAnswerFrom(to));
    }
    if (answer.status === NOT_THE_RECIPIENT) {
      gate.doubt(to.address);
      throw notThere(to);
    }
    return answer;
  }

  async function call<In extends z.ZodType, Out extends z.ZodType>(deviceId: string, route: LinkRoute<In, Out>, input: z.input<In>, options: { timeoutMs?: number } = {}): Promise<z.output<Out>> {
    const answer = deviceId === id ? await answerHere(route.name, input) : await askPeer(reach(deviceId), route.name, input, options.timeoutMs ?? 30_000);
    const name = saved.peers[deviceId]?.name ?? selfIdentity().name;
    if (answer.status !== 200) throw new DeviceLinkError(answer.status, errorText(answer.body) ?? `${name} answered ${answer.status}.`);
    const output = route.output.safeParse(answer.body);
    if (!output.success) throw new DeviceLinkError(502, `${name} answered ${route.name} with something else: ${z.prettifyError(output.error)}`);
    return output.data;
  }

  function isFirstMiss(peerId: string): boolean {
    if (!online.has(peerId) || missedOne.delete(peerId)) return false;
    missedOne.add(peerId);
    return true;
  }

  async function probe(peer: TailnetNode): Promise<{ online: string[]; unreachable?: string[] } | null> {
    let them: Awaited<ReturnType<typeof whoAnswers>>;
    try {
      them = await whoAnswers({ address: peer.address, name: peer.hostName });
    } catch (error) {
      const there = Object.keys(saved.peers).filter((peerId) => saved.peers[peerId]!.address === peer.address);
      const busy = timedOut(error) ? there.filter(isFirstMiss) : [];
      return { online: busy, unreachable: there.filter((peerId) => !busy.includes(peerId)) };
    }
    if (!them || them.id === id) return null;
    const { name, alwaysOn, platform, webAddresses: reachedAt } = them;
    const { lastSeenAt } = saved.peers[them.id] ?? {};
    saved.peers[them.id] = { name, alwaysOn, address: peer.address, ...(platform ? { platform } : {}), ...(lastSeenAt ? { lastSeenAt } : {}), ...(reachedAt ? { webAddresses: reachedAt } : {}) };
    seenNow(them.id);
    missedOne.delete(them.id);
    return { online: [them.id] };
  }

  function noticeWhoLeft({ self, peers }: Tailnet): void {
    const at = missingClock();
    if (at - watchedAt > UNWATCHED_MS) missingSince.clear();
    watchedAt = at;
    for (const [peerId, peer] of Object.entries(saved.peers)) {
      const node = peers.find((one) => one.address === peer.address);
      if (node) missingSince.delete(peerId);
      else if (!missingSince.has(peerId)) missingSince.set(peerId, at);
      if (node ? node.userId === self.userId : at - missingSince.get(peerId)! < GONE_AFTER_MS) continue;
      peer.left = true;
    }
  }

  function announceLeft(): void {
    const left = everyoneLeft();
    if (left === announcedLeft) return;
    announcedLeft = left;
    for (const listener of leftListeners) listener();
  }

  async function refresh(): Promise<void> {
    const answer = cli ? await readTailnet(cli) : null;
    tailscaleMissedOne = answer === NO_ANSWER && !tailscaleMissedOne;
    if (tailscaleMissedOne) return;
    const next = answer === NO_ANSWER ? null : answer;
    tailnet = next;
    await gate.read(next);
    if (!next) {
      online = new Set();
      unreachable = new Set();
      missingSince.clear();
      return;
    }
    saved.self.tailscaleName = next.self.hostName;
    noticeWhoLeft(next);
    listener.follow(next.self.address);
    deps.onTailnetAddress(next.self.address);
    const mine = next.peers.filter((peer) => peer.userId === next.self.userId && peer.online);
    const probed = await Promise.all(mine.map(probe));
    online = new Set(probed.flatMap((one) => one?.online ?? []));
    unreachable = new Set(probed.flatMap((one) => one?.unreachable ?? []));
    for (const [peerId, at] of seenAt) {
      const peer = saved.peers[peerId];
      if (peer && (!online.has(peerId) || !peer.lastSeenAt || Date.parse(at) - Date.parse(peer.lastSeenAt) >= SEEN_SAVE_MS)) peer.lastSeenAt = at;
    }
    save();
    announceLeft();
  }

  let stopped = false;
  let nextRefresh: NodeJS.Timeout | undefined;
  let refreshing: Promise<void>;
  const loop = async () => {
    await refresh().catch((error: unknown) => console.warn(`device link: refresh failed: ${(error as Error).message}`));
    announceDevices();
    if (!stopped) nextRefresh = setTimeout(() => { refreshing = loop(); }, REFRESH_MS).unref();
  };

  refreshing = loop();
  const link: DeviceLink = {
    id,
    firstLook: refreshing,
    get name() { return selfIdentity().name; },
    devices,
    webAddresses() {
      const all = [deps.webAddresses(), ...Object.values(saved.peers).flatMap((peer) => peer.webAddresses ?? [])];
      return { ports: [...new Set(all.flatMap(({ ports }) => ports))], hosts: [...new Set(all.flatMap(({ hosts }) => hosts))] };
    },
    hasLeft,
    onLeftChanged(listener) { leftListeners.add(listener); },
    call,
    handle(route, handler) {
      if (handlers.has(route.name) && handlers.get(route.name)?.input !== route.input) throw new Error(`two parts of Tako answer other devices under the name ${route.name}`);
      handlers.set(route.name, { input: route.input, handler: handler as Handler });
    },
    rawRequest,
    handleRawRequest(name, handler) {
      rawHandlers.set(name, handler);
    },
    routes: async ({ req, res, path, method, json, readBody }) => {
      if (path === "/api/devices" && method === "GET") return json(res, 200, view());
      const deviceId = /^\/api\/devices\/([\w-]+)$/.exec(path)?.[1];
      if (!deviceId || method !== "PATCH") return PASS;
      const change = deviceSettings.safeParse(await readBody(req, 4_096));
      if (!change.success) return json(res, 400, { error: z.prettifyError(change.error) });
      if (deviceId === id) applySelf(change.data);
      else {
        try {
          const them = await call(deviceId, settings, change.data);
          saved.peers[deviceId] = { ...saved.peers[deviceId]!, name: them.name, alwaysOn: them.alwaysOn };
          online.add(deviceId);
          seenNow(deviceId);
          unreachable.delete(deviceId);
          save();
          announceDevices();
        } catch (error) {
          if (!(error instanceof DeviceLinkError)) throw error;
          return json(res, error.status === 404 ? 404 : 502, { error: error.message });
        }
      }
      return json(res, 200, devices().find((device) => device.id === deviceId));
    },
    async stop() {
      stopped = true;
      clearTimeout(nextRefresh);
      await refreshing;
      listener.close();
    },
  };
  link.handle(identity, async () => ({ ...selfIdentity(), checksRecipient: true, webAddresses: deps.webAddresses() }));
  link.handle(settings, async (change) => applySelf(change));
  return link;
}
