import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { buffer, text } from "node:stream/consumers";
import { z } from "zod";

import { DATA_DIR } from "../config.ts";
import { ATTACHMENTS_DIR, FILE_MIMES, imageMimeOf, saveNamedAttachment } from "../attachments.ts";
import { CHAT_ATTACHMENT } from "../cloud-send-chats.ts";
import { decodeAttachmentAttribute } from "../message-file.ts";
import { onJsonBody, peekBody, peekedBody, replacePeekedBody } from "../harness/http.ts";
import { runsOn } from "../bot-moves.ts";
import { livesOn, type MovedOutEntries } from "../device-move/moved-out.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteContext, type RouteHandler } from "../routes/table.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { notifyPhones, phoneFrame } from "../mobile/link.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { reorderStable } from "../../../packages/shared/bot-order.ts";
import { UPLOAD_THREAD_PARAM, type WireDevice } from "../../../packages/shared/device-link.ts";
import type { SharedListGap } from "../../../packages/shared/home.ts";
import type { NotificationLogEntry } from "../../../packages/shared/notification.ts";
import { TRACKED_TASKS_FRAME, type TrackedTaskView } from "../../../packages/shared/tracked-task-view.ts";
import { SKILLS_FRAME } from "../../../packages/shared/app-skills.ts";
import { LIST_CHANGED_FRAME } from "../../../packages/shared/list-changes.ts";
import type { LiveCallState, ServerFrame } from "../../../packages/shared/wire.ts";
import { CallsElsewhere } from "../voice/calls-elsewhere.ts";
import { startHomeIndex, type HomeIndex } from "../home-index/device.ts";
import { botRow, type BotRow, type KnownView, type TaskRow, type ThreadRow, type WrittenRows } from "../home-index/rows.ts";
import type { BotRecord, Store, StoreChange } from "../store.ts";
import type { NotificationsElsewhere } from "../routes/tako-notifications.ts";
import { bodyOf, createAnswers, mayHaveGoneThrough } from "./answers.ts";
import { createRemoteAutomations, type AutomationsHere } from "./automations.ts";
import { AT_ONCE_HEADER, createDeviceReads, READ_MS, within } from "./reads.ts";
import { createPlaces, type Holders } from "./places.ts";
import { policyFor, type MergedAnswer } from "./policy.ts";
import { APP_DID_NOT_ANSWER, APP_STREAM, appEvents, appRequest, appStreamRequest, LIVES_ON_HEADER, ownRequest, OWN_ONLY_HEADER, RELAYED_FIELD, relayAnswer, THREAD_ROUTED_HEADER, type ThreadRouted, type Loopback } from "./serve.ts";

type Wire = Record<string, unknown> & { id: string };
type BotThere = Pick<BotRecord, "id"> & Partial<BotRecord>;
interface Chat { bots?: Wire[]; sections?: string[]; computerControl?: Record<string, unknown> }

type Relay = "passed on" | "handled by relay()" | "stays on its device";
const RELAY_OF: Record<ServerFrame["kind"], Relay> = {
  message: "passed on", "message.patch": "passed on", thread: "passed on", runtime: "passed on", "bot.deleted": "passed on",
  "notifications.read": "passed on", "design.changed": "passed on", "design.deleted": "passed on",
  "computer-state": "passed on", "computer-control": "passed on", "computer-use": "passed on", "computer-pointer": "passed on", "browser-part": "passed on", "voice-gpu-failed": "passed on", "own-voices": "handled by relay()",
  "mcp.changed": "passed on", [TRACKED_TASKS_FRAME]: "passed on", [SKILLS_FRAME]: "passed on", [LIST_CHANGED_FRAME]: "passed on",
  bot: "handled by relay()", notify: "handled by relay()", config: "handled by relay()", "bot.queued": "handled by relay()", waits: "handled by relay()",
  routine: "handled by relay()", "routine.deleted": "handled by relay()", "routine.run": "handled by relay()",
  webhook: "handled by relay()", "webhook.attempt": "handled by relay()", "webhook.deleted": "handled by relay()",
  sections: "stays on its device", sharedList: "stays on its device", "bots.order": "stays on its device", "ui-prefs": "stays on its device",
  "automations.stale": "stays on its device", "lists.stale": "stays on its device", screen: "stays on its device", "live.call": "handled by relay()",
};
const SYNC_MS = 4_000;
const POLL_WAIT_MS = 15_000;
const RETRY_MS = 2_000;
const REWRITE_MS = 30_000;
const KNOWN_NOTIFICATIONS = 2_000;
const KEPT_NEW = 500;
const MOVING_ASK_MS = 3_000;
const movingNow = linkRoute("moving-now", z.object({ ids: z.array(z.string().max(200)).max(500) }), z.object({ refusal: z.string().nullable(), livesOn: z.string().optional() }));
const INDEXED_CHANGES = new Set<StoreChange["type"]>(["bot", "bot.deleted", "bot.left", "thread.deleted"]);
const GONE_FROM_A_LIST = new Set(["routine.deleted", "webhook.deleted", "waits"]);
const IN_AN_ATTACHMENTS_FOLDER = /[\\/]attachments[\\/]([A-Za-z0-9-]{1,80}\.[A-Za-z0-9]{1,10})$/;
const ATTACHED = /<attached-(?:image|file) path="([^"]+)" name="([^"]*)"/g;

type Task = { threadId?: unknown; hostedOn?: unknown };
const ownTasks = (owner: Wire): Task[] => (Array.isArray(owner.tasks) ? owner.tasks as Task[] : []).filter((task) => task.hostedOn === undefined);
const threadIds = (owner: Wire): string[] => [owner.threadId, owner.mainThreadId, ...ownTasks(owner).map((task) => task.threadId)]
  .filter((id): id is string => typeof id === "string");

export interface HostedHere {
  botOf(threadId: string): { botId: string } | undefined;
  hosts(botId: string): boolean;
  threads(): Array<{ botId: string; task: { threadId: string; title: string } }>;
  hasLeft(threadId: string): boolean;
}

export function createDeviceBotRoutes(deps: { link: DeviceLink; broadcast: (payload: Record<string, unknown>, options?: { adminOnly?: boolean }) => void; here: (botId: string) => boolean;
  store: Pick<Store, "bots" | "botByThread" | "reorderBots" | "onChange">; own: Loopback; home(): string | null; chosenHome(): string | null;
  hostedHere: HostedHere; localBot(id: string): object | null; movedOut: Pick<MovedOutEntries, "get" | "all">; movingRefusal(ids: readonly string[]): string | null; sawBusy(botId: string): void; ownVoicesChangedOn(deviceId: string): void; automations: AutomationsHere; person(auth: RequestAuth): boolean }):
  { routes: RouteHandler; index: HomeIndex; busyElsewhere(botId: string): boolean | "not known" | undefined; notificationsElsewhere: NotificationsElsewhere; botsElsewhere(): BotRow[]; tasksElsewhere(): TaskRow[]; listsIncomplete(): boolean; copyAttachmentHere(deviceId: string, stored: string): Promise<"stored" | "gone" | "unanswered">; holderOf(subject: "bot" | "thread", id: string): Promise<string | undefined>; hasBot(botId: string): boolean; otherDeviceOf(botId: string, threadId: string | undefined): Promise<WireDevice | "home-away" | "not-ready" | undefined>; calls: CallsElsewhere; botOnItsDevice(botId: string): Promise<BotThere | undefined>; onBotChangedElsewhere(listener: (bot: BotThere) => void): void; shapeFrame(payload: Record<string, unknown>): Record<string, unknown> | null } {
  const { link, broadcast, here, store, hostedHere } = deps;
  const onlineOthers = () => new Set(link.devices().filter((device) => !device.self && device.online).map((device) => device.id));
  const isOnline = (deviceId: string) => onlineOthers().has(deviceId);
  const movedAway = (botId: string) => (store.bots.some((bot) => bot.id === botId) ? null : deps.movedOut.get(botId));
  let shownOnline = new Set<string>();
  const following = new Set<string>();
  const owners = { bots: new Map<string, string>(), threads: new Map<string, string>() };
  const threadBots = new Map<string, string>();
  const lastOwner = new Map<string, string>();
  const inboxLines = new Map<string, string>();
  const notificationOwners = new Map<string, string>();
  const holders = new Map<string, string>();
  const madeThere = new Map<string, string>();
  const hostedRows = new Map<string, ThreadRow>();
  const hostedTasks = new Map<string, Task[]>();
  const botListeners = new Set<(bot: BotThere) => void>();

  const elsewhere = (bot: Wire, owner: string): Wire => bot.defaultBot && owner !== deps.chosenHome() ? { ...bot, defaultBot: undefined, sidebarHidden: true } : bot;

  const asRelayed = (bot: Wire, owner: string): Wire => ({ ...elsewhere(bot, owner), chiefOfStaff: undefined, deviceOffline: false, deviceId: owner });

  const reads = createDeviceReads({ ask: askJson, changedSinceServed: listsStale });
  const automations = createRemoteAutomations({
    selfId: link.id, reads, here: deps.automations, devices: () => link.devices().filter((device) => !device.self), read: askJson,
    botOwner: (botId) => (here(botId) ? link.id : owners.bots.get(botId)),
    hasBots: (deviceId) => remoteBots(index.lastRead()).some((bot) => bot.owner === deviceId),
  });
  function listsStale(deviceId: string, missed: { chats?: true } = {}): void {
    automationsStale(deviceId);
    broadcast({ kind: "lists.stale", ...missed, [RELAYED_FIELD]: deviceId });
  }
  const automationsStale = (deviceId: string) => {
    broadcast({ kind: "automations.stale", [RELAYED_FIELD]: deviceId });
    broadcast({ kind: "waits", [RELAYED_FIELD]: deviceId });
  };

  const isOutdated = (threadId: unknown, owner: unknown): boolean => typeof threadId === "string" && owner !== link.id && threadIsHere(threadId) && !hostedHere.hasLeft(threadId);
  const hostedMap = (view: KnownView | null) => {
    const byBot = new Map<string, Task[]>();
    for (const row of view?.threads ?? []) {
      if (row.hostedTask) byBot.set(row.botId, [...(byBot.get(row.botId) ?? []).filter(({ threadId }) => threadId !== row.id), { ...row.hostedTask, hostedOn: row.owner }]);
    }
    return byBot;
  };

  function withHosted(bot: Wire): Wire {
    const own = new Map<unknown, Task>(hostedHere.threads().map(({ task }) => [task.threadId, task]));
    const hosted = hostedTasks.get(bot.id)?.filter((task) => !isOutdated(task.threadId, task.hostedOn)).map((task) => (task.hostedOn === link.id ? { ...own.get(task.threadId) ?? task, hostedOn: link.id } : task));
    if (!hosted) return bot;
    const ids = new Set(hosted.map((task) => task.threadId));
    const tasks = (Array.isArray(bot.tasks) ? bot.tasks as Task[] : []).filter((task) => !ids.has(task.threadId));
    return { ...bot, tasks: [...tasks, ...hosted] };
  }

  const ownerMaps = (view: KnownView | null) => {
    for (const map of [...Object.values(owners), threadBots]) map.clear();
    for (const bot of remoteBots(view)) {
      owners.bots.set(bot.id, bot.owner);
      for (const id of threadIds(bot)) { owners.threads.set(id, bot.owner); threadBots.set(id, bot.id); }
    }
    hostedRows.clear();
    for (const row of view?.threads ?? []) {
      if (!row.hostedTask) continue;
      hostedRows.set(row.id, row);
      if (row.owner !== link.id) owners.threads.set(row.id, row.owner);
    }
    for (const listed of Object.values(owners)) for (const id of listed.keys()) madeThere.delete(id);
  };

  const deviceName = (id: string) => [...link.devices(), ...index.lastRead()?.devices ?? []].find((device) => device.id === id)?.name ?? id;
  const shown = ({ owner, ...row }: BotRow): Wire => ({ ...elsewhere(row, owner), chiefOfStaff: undefined, device: { id: owner, name: deviceName(owner) }, deviceOffline: !isOnline(owner), fromIndex: true });
  const remoteBots = (view: KnownView | null) => (view?.bots ?? [])
    .map((row) => (row.owner === link.id ? { ...row, owner: movedAway(row.id)?.to ?? link.id } : row))
    .filter((row) => row.owner !== link.id && !here(row.id));
  const inOrder = <T extends { id: string }>(bots: readonly T[], view: KnownView | null) => reorderStable(bots, view?.order ?? []);
  const everyBot = (view: KnownView | null) => inOrder([...store.bots.filter((bot) => here(bot.id)), ...remoteBots(view)].map(({ id }) => ({ id })), view);

  const showOrder = (botIds: string[]) => {
    const local = botIds.filter(here);
    if (local.join() !== store.bots.filter((bot) => here(bot.id)).map((bot) => bot.id).join()) store.reorderBots(local);
    broadcast({ kind: "bots.order", botIds });
  };

  function indexChanged(view: KnownView | null, before: KnownView | null): void {
    ownerMaps(view);
    if (!view) return;
    const hosted = hostedMap(view);
    const moved = [...new Set([...hosted.keys(), ...hostedTasks.keys()])].filter((botId) => JSON.stringify(hosted.get(botId)) !== JSON.stringify(hostedTasks.get(botId)));
    hostedTasks.clear();
    for (const [botId, tasks] of hosted) hostedTasks.set(botId, tasks);
    for (const botId of moved) {
      const row = here(botId) ? null : remoteBots(view).find((one) => one.id === botId);
      const bot = row ? shown(row) : deps.localBot(botId);
      if (bot) broadcast({ kind: "bot", bot, ...(row ? { [RELAYED_FIELD]: row.owner } : {}) });
    }
    const now = new Set(view.bots.map((row) => row.id));
    for (const gone of remoteBots(before).filter((row) => !now.has(row.id))) broadcast({ kind: "bot.deleted", botId: gone.id, [RELAYED_FIELD]: gone.owner });
    for (const row of remoteBots(view)) {
      const was = before?.bots.find((one) => one.id === row.id);
      if (JSON.stringify(was) !== JSON.stringify(row)) broadcast({ kind: "bot", bot: shown(row), [RELAYED_FIELD]: row.owner });
    }
    for (const deviceId of new Set(view.bots.filter((row) => lastOwner.has(row.id) && lastOwner.get(row.id) !== row.owner).map((row) => row.owner))) automationsStale(deviceId);
    for (const row of view.bots) lastOwner.set(row.id, row.owner);
    if (JSON.stringify(view.order) !== JSON.stringify(before?.order)) showOrder(everyBot(view).map((bot) => bot.id));
    if (JSON.stringify(view.sections) !== JSON.stringify(before?.sections)) broadcast({ kind: "sections", sections: view.sections });
  }

  async function ownRows(): Promise<WrittenRows> {
    const answer = await ownRequest(deps.own, { method: "GET", path: "/api/bots?messages=0" });
    if (answer.status !== 200) throw new Error(`/api/bots answered ${answer.status}`);
    const chat = JSON.parse(Buffer.from(answer.body, "base64").toString("utf8")) as Chat;
    const bots = (chat.bots ?? []).filter((bot) => here(bot.id)).map((bot) => botRow.parse({ ...bot, owner: link.id }));
    const titleOf = (owner: Wire, threadId: string) =>
      (Array.isArray(owner.tasks) ? owner.tasks.find((task: { threadId?: unknown }) => task.threadId === threadId)?.title : undefined) ?? String(owner.name ?? "");
    const threads: ThreadRow[] = bots.flatMap((owner) => threadIds(owner).map((id) => ({ id, owner: link.id, botId: owner.id, title: titleOf(owner, id) })));
    for (const { botId, task } of hostedHere.threads()) threads.push({ id: task.threadId, owner: link.id, botId, title: task.title, hostedTask: task });
    return { bots, threads, arriving: store.bots.filter((bot) => !here(bot.id)).map((bot) => bot.id), leftFor: Object.fromEntries(deps.movedOut.all().map(({ botId, to }) => [botId, to])) };
  }

  const index = startHomeIndex({ link, lastListFile: join(DATA_DIR, "home-list.json"), home: deps.home, ownRows, changed: indexChanged });
  ownerMaps(index.lastRead());
  for (const [botId, tasks] of hostedMap(index.lastRead())) hostedTasks.set(botId, tasks);
  store.onChange((change) => {
    if (INDEXED_CHANGES.has(change.type)) index.writeOwnRowsSoon();
    if (change.type !== "bot.left") return;
    ownerMaps(index.lastRead());
    mayBeOnAnotherDevice(link.id);
  });

  const calls = new CallsElsewhere({
    link,
    async ask(deviceId, method, path, body, auth) {
      const sent = Buffer.from(JSON.stringify(body));
      const answer = await sendStream(deviceId, method, path, { "content-type": "application/json", "content-length": String(sent.length) }, Readable.from(sent), auth && deps.person(auth));
      const said = await text(answer);
      if (answer.statusCode === 502 && said.includes(APP_DID_NOT_ANSWER)) throw new DeviceLinkError(502, APP_DID_NOT_ANSWER);
      return { status: answer.statusCode!, body: JSON.parse(said) };
    },
    callOn: async (deviceId) => (await askJson<{ call: LiveCallState | null }>(deviceId, "/api/voice/call")).call,
    self: () => ({ id: link.id, name: link.name }),
    nameOf: (deviceId) => nameOf(deviceId),
    broadcast: (deviceId, call) => broadcast({ kind: "live.call", botId: call.botId, threadId: call.threadId, call, [RELAYED_FIELD]: deviceId }, { adminOnly: true }),
  });

  const announce = (deviceId: string) => {
    for (const row of remoteBots(index.lastRead()).filter((one) => one.owner === deviceId)) broadcast({ kind: "bot", bot: shown(row), [RELAYED_FIELD]: deviceId });
  };

  async function ask(deviceId: string, method: string, path: string, timeoutMs = 30_000, body?: Buffer) {
    const answer = await link.call(deviceId, appRequest, { method, path, ...(body ? { type: "application/json", body: body.toString("base64") } : {}) }, { timeoutMs });
    return { ...answer, bytes: Buffer.from(answer.body, "base64") };
  }
  async function askJson<T>(deviceId: string, path: string, timeoutMs = SYNC_MS): Promise<T> {
    const answer = await ask(deviceId, "GET", path, timeoutMs);
    if (answer.status !== 200) throw new Error(`${path} answered ${answer.status}`);
    return JSON.parse(answer.bytes.toString("utf8")) as T;
  }

  function ownedNotification(id: string, deviceId: string): void {
    notificationOwners.delete(id);
    notificationOwners.set(id, deviceId);
    if (notificationOwners.size > KNOWN_NOTIFICATIONS) notificationOwners.delete(notificationOwners.keys().next().value!);
  }

  const pushesHere = () => deps.home() === link.id;
  const pushRelayed = (notification: NotificationLogEntry, relayedPushedTo: string[] = []) => {
    if (pushesHere()) notifyPhones(notification, { adminOnly: true, relayedPushedTo });
  };

  function relayNotify(deviceId: string, { pushedTo, phones: _theirPhones, ...frame }: Record<string, unknown>): void {
    const notification = frame.notification as NotificationLogEntry;
    ownedNotification(notification.id, deviceId);
    reads.changedThere(deviceId);
    broadcast({ ...frame, ...(pushesHere() ? phoneFrame(notification, { adminOnly: true }) : {}), [RELAYED_FIELD]: deviceId }, { adminOnly: true });
    pushRelayed(notification, Array.isArray(pushedTo) ? pushedTo : []);
  }

  function mayBeOnAnotherDevice(goneFrom: string): void {
    for (const { id } of link.devices()) if (id !== goneFrom && id !== link.id) reads.changedThere(id);
  }

  function relay(deviceId: string, payload: Record<string, unknown>): void {
    const kind = String(payload.kind);
    if (GONE_FROM_A_LIST.has(kind)) mayBeOnAnotherDevice(deviceId);
    const automation = automations.relayed(deviceId, payload);
    if (automation === "drop") return;
    if (automation !== "not-an-automation") return broadcast({ ...automation, [RELAYED_FIELD]: deviceId });
    if (kind === "notify") return relayNotify(deviceId, payload);
    if (kind === "own-voices") {
      deps.ownVoicesChangedOn(deviceId);
      return broadcast({ ...payload, [RELAYED_FIELD]: deviceId });
    }
    if (kind === "live.call") return calls.told(deviceId, payload.call as LiveCallState);
    if (kind === "config") return broadcast({ kind: LIST_CHANGED_FRAME, list: "settings", [RELAYED_FIELD]: deviceId });
    if (kind === "bot") {
      const bot = payload.bot as Wire & BotThere;
      if (here(bot.id) || !runsOn(bot, deviceId)) return;
      owners.bots.set(bot.id, deviceId);
      for (const id of threadIds(bot)) { owners.threads.set(id, deviceId); threadBots.set(id, bot.id); }
      if (bot.busy) deps.sawBusy(bot.id);
      broadcast({ ...payload, bot: asRelayed(bot, deviceId), [RELAYED_FIELD]: deviceId });
      for (const changed of botListeners) changed(bot);
      return;
    }
    if (RELAY_OF[kind as ServerFrame["kind"]] !== "passed on") return;
    const listedOwner = kind === "bot.deleted" ? owners.bots.get(String(payload.botId)) : undefined;
    if (listedOwner && listedOwner !== deviceId) return;
    const hostedThere = typeof payload.threadId === "string" && hostedRows.get(payload.threadId)?.owner === deviceId;
    const about = typeof payload.botId === "string" ? payload.botId : typeof payload.threadId === "string" ? threadBots.get(payload.threadId) : undefined;
    if (typeof payload.threadId === "string") owners.threads.set(payload.threadId, deviceId);
    if (hostedThere || !about || !here(about)) broadcast({ ...payload, [RELAYED_FIELD]: deviceId });
  }

  async function follow(deviceId: string): Promise<void> {
    let stream: string | null = null;
    let after = 0;
    const lastSeenAt = link.devices().find((device) => device.id === deviceId)?.lastSeenAt;
    let heardUntil = lastSeenAt === undefined ? undefined : Date.parse(lastSeenAt);
    for (;;) {
      try {
        const answer: z.output<typeof appEvents.output> =
          await link.call(deviceId, appEvents, { stream, after, waitMs: POLL_WAIT_MS, heardUntil }, { timeoutMs: POLL_WAIT_MS + 5_000 });
        stream = answer.stream;
        after = answer.last;
        reads.askSilentAgain(deviceId);
        if (answer.reset) {
          await Promise.all([automations.sync(deviceId), calls.askAgain(deviceId)]);
          deps.ownVoicesChangedOn(deviceId);
          listsStale(deviceId, { chats: true });
          broadcast({ kind: "bot.queued", queues: automations.queued(), [RELAYED_FIELD]: deviceId });
        }
        for (const { notification, pushedTo } of answer.unheard ?? []) pushRelayed(notification, pushedTo);
        for (const frame of answer.frames) relay(deviceId, frame.payload);
        heardUntil = answer.heardUntil;
      } catch {
        stream = null;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  const listGap = () => (link.devices().some((device) => !device.self) ? index.gap() : null);
  const listsIncomplete = () => listGap() !== null || index.awaitsRows();
  let shownGap: SharedListGap = null;
  const tick = () => {
    const known = [...link.devices().filter((device) => !device.self).map((device) => device.id), ...(index.lastRead()?.devices ?? []).map((device) => device.id)];
    for (const deviceId of new Set(known)) {
      if (deviceId === link.id || following.has(deviceId)) continue;
      following.add(deviceId);
      void follow(deviceId);
    }
    for (const deviceId of automations.forgetUnlinked()) {
      reads.forget(deviceId);
      listsStale(deviceId);
      broadcast({ kind: "bot.queued", queues: automations.queued(), [RELAYED_FIELD]: deviceId });
    }
    const linked = new Set(link.devices().map((device) => device.id));
    for (const remembered of [inboxLines, notificationOwners, holders, madeThere]) for (const [id, deviceId] of remembered) if (!linked.has(deviceId)) remembered.delete(id);
    const nowOnline = onlineOthers();
    for (const deviceId of new Set([...nowOnline, ...shownOnline])) if (nowOnline.has(deviceId) !== shownOnline.has(deviceId)) {
      announce(deviceId);
      listsStale(deviceId);
      if (nowOnline.has(deviceId)) deps.ownVoicesChangedOn(deviceId);
      else calls.away(deviceId);
    }
    shownOnline = nowOnline;
    for (const deviceId of nowOnline) void calls.hangUpAgain(deviceId);
    const gap = listGap();
    if (gap === shownGap) return;
    broadcast({ kind: "sharedList", gap });
    shownGap = gap;
  };
  setInterval(tick, RETRY_MS).unref();
  setInterval(() => index.writeOwnRowsSoon(), REWRITE_MS).unref();
  tick();

  const sendStream = (deviceId: string, method: string, path: string, headers: IncomingMessage["headers"], body?: Readable, person = false) =>
    link.rawRequest(deviceId, APP_STREAM, { headers: appStreamRequest(method, path, headers, person), body });

  function sameUploadEachSend(sendId: string, local: string): string {
    const hex = createHash("sha256").update(`${sendId}\n${local}`).digest("hex");
    return [hex.slice(0, 8), hex.slice(8, 12), `8${hex.slice(13, 16)}`, `8${hex.slice(17, 20)}`, hex.slice(20, 32)].join("-");
  }

  async function handOver(deviceId: string, local: string, name: string, sendId: unknown): Promise<string> {
    if (dirname(local) !== ATTACHMENTS_DIR || !/^[\w-]+\.\w+$/.test(basename(local)) || !existsSync(local)) return local;
    const file = await open(local);
    const [{ size }, { buffer, bytesRead }] = await Promise.all([file.stat(), file.read(Buffer.alloc(12), 0, 12, 0)]).finally(() => file.close());
    const image = imageMimeOf(buffer.subarray(0, bytesRead));
    const mime = image ?? Object.keys(FILE_MIMES).find((one) => FILE_MIMES[one] === extname(local)) ?? "text/plain";
    const uploadId = typeof sendId === "string" ? sameUploadEachSend(sendId, local) : randomUUID();
    const path = image ? `/api/attachments?uploadId=${uploadId}` : `/api/files?name=${encodeURIComponent(name)}&uploadId=${uploadId}`;
    const content = createReadStream(local);
    const answer = await sendStream(deviceId, "POST", path, { "content-type": mime, "content-length": String(size) }, content).finally(() => content.destroy());
    const reply = JSON.parse(await text(answer)) as { path?: string; error?: string };
    if (answer.statusCode !== 201 || !reply.path) throw Object.assign(new Error(reply.error ?? `${name} could not be sent to the other device`), { status: answer.statusCode });
    return reply.path;
  }

  async function withAttachmentsThere(deviceId: string, body: Buffer): Promise<Buffer> {
    const message = JSON.parse(body.toString("utf8")) as { text?: unknown; sendId?: unknown };
    if (typeof message.text !== "string") return body;
    let text = message.text;
    for (const [tag, local, name] of message.text.matchAll(ATTACHED)) {
      const there = await handOver(deviceId, local!, decodeAttachmentAttribute(name!), message.sendId);
      text = text.replace(tag, () => tag.replace(local!, () => there));
    }
    return text === message.text ? body : Buffer.from(JSON.stringify({ ...message, text }));
  }

  async function copyAttachmentHere(deviceId: string, stored: string): Promise<"stored" | "gone" | "unanswered"> {
    const answer = await sendStream(deviceId, "GET", `${CHAT_ATTACHMENT}${stored}`, {}, undefined, true).catch(() => null);
    if (answer?.statusCode === 200) {
      await saveNamedAttachment(stored, answer);
      return "stored";
    }
    answer?.resume();
    return answer?.statusCode === 404 ? "gone" : "unanswered";
  }

  async function bringAttachment(stored: string, name: string): Promise<void> {
    const others = link.devices().filter((device) => !device.self);
    const unanswered: string[] = [];
    for (const device of others.filter(({ online }) => online)) {
      const got = await copyAttachmentHere(device.id, stored);
      if (got === "stored") return;
      if (got === "unanswered") unanswered.push(device.name);
    }
    const mayHaveIt = [...unanswered, ...others.filter(({ online }) => !online).map((device) => device.name)];
    const where = mayHaveIt.length === 1 ? `is on ${mayHaveIt[0]}, which isn't answering` : mayHaveIt.length ? `is on one of these devices, which aren't answering: ${mayHaveIt.join(", ")}` : "isn't on any of your devices any more";
    throw Object.assign(new Error(`${name} ${where}. Nothing was sent.`), { status: 409 });
  }

  async function withAttachmentsHere(req: IncomingMessage): Promise<void> {
    if (!link.devices().some((device) => !device.self)) return;
    const message = await bodyOf(req);
    if (typeof message.text !== "string") return;
    let text = message.text;
    for (const [tag, path, name] of message.text.matchAll(ATTACHED)) {
      const stored = IN_AN_ATTACHMENTS_FOLDER.exec(path!)?.[1];
      if (!stored) continue;
      const here = join(ATTACHMENTS_DIR, stored);
      if (!existsSync(here)) await bringAttachment(stored, decodeAttachmentAttribute(name!));
      text = text.replace(tag, () => tag.replace(path!, () => here));
    }
    if (text !== message.text) replacePeekedBody(req, Buffer.from(JSON.stringify({ ...message, text })));
  }

  const nameOf = (deviceId: string) => link.devices().find((device) => device.id === deviceId)?.name ?? "That device";

  function rememberMade(deviceId: string, body: string): void {
    const { bot, bots = [], routine, webhook, run, task } = JSON.parse(body) as { bot?: Wire; bots?: Wire[]; routine?: Wire; webhook?: Wire; run?: Wire; task?: { threadId: string } };
    const made = [bot, ...bots].flatMap((one) => (one && !places.holderNow("bot", one.id) ? [one.id, ...threadIds(one)] : []));
    for (const id of [...made, routine?.id, webhook?.id, run?.id, task?.threadId]) if (id) madeThere.set(id, deviceId);
    while (madeThere.size > KEPT_NEW) madeThere.delete(madeThere.keys().next().value!);
  }

  async function forward(deviceId: string, ctx: RouteContext): Promise<void> {
    const { req, res, url, method, auth } = ctx;
    try {
      const hasBody = method !== "GET" && method !== "HEAD";
      const message = hasBody && url.pathname.endsWith("/messages") && String(req.headers["content-type"]).startsWith("application/json");
      const raw = message ? await peekBody(req) : peekedBody(req);
      const sent = raw && message ? await withAttachmentsThere(deviceId, raw) : raw;
      const body = sent ? Readable.from(sent) : hasBody ? req : undefined;
      const answer = await sendStream(deviceId, method, `${url.pathname}${url.search}`, sent ? { ...req.headers, "content-length": String(sent.length) } : req.headers, body, deps.person(auth));
      if (hasBody) reads.changedThere(deviceId);
      const livesOn = (message || !hasBody) && answer.statusCode === 409 && link.devices().find((device) => device.id === answer.headers[LIVES_ON_HEADER]);
      if (livesOn) {
        answer.resume();
        return forward(livesOn.id, ctx);
      }
      if (answer.statusCode === 502) {
        const bytes = await buffer(answer);
        const lost = String(answer.headers["content-type"]).startsWith("application/json") && bytes.includes(APP_DID_NOT_ANSWER);
        if (!lost) return void res.writeHead(502, { "content-type": answer.headers["content-type"] ?? "application/json" }).end(bytes);
        const name = nameOf(deviceId);
        return void res.writeHead(503, { "content-type": "application/json" }).end(JSON.stringify({ error: hasBody ? mayHaveGoneThrough(name) : `${name} is on, but Tako there did not answer.` }));
      }
      if (method === "POST" && answer.statusCode === 201 && String(answer.headers["content-type"]).startsWith("application/json")) {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.once("end", () => rememberMade(deviceId, Buffer.concat(chunks).toString("utf8")));
      }
      if (method === "PATCH" && answer.statusCode === 200 && url.pathname.startsWith("/api/bots/")) {
        const changed = JSON.parse((await buffer(answer)).toString("utf8")) as { bot?: Wire };
        return ctx.json(res, 200, changed.bot ? { ...changed, bot: withHosted(asRelayed(changed.bot, deviceId)) } : changed);
      }
      relayAnswer(answer, res);
    } catch (error) {
      if (res.headersSent) throw error;
      if (req.destroyed && !req.complete) return void res.destroy();
      if (method !== "GET" && method !== "HEAD") reads.changedThere(deviceId);
      const status = Number(Reflect.get(Object(error), "status")) || 502;
      const why = whyNotOnline(link.devices().find((device) => device.id === deviceId) ?? { name: "That device" });
      const offline = status >= 502;
      const read = method === "GET" || method === "HEAD";
      const offlineReason = read ? why : status === 504 ? mayHaveGoneThrough(nameOf(deviceId))
        : `${why.slice(0, -1)}, so nothing was changed.`;
      res.writeHead(status === 413 ? 413 : offline ? 503 : 502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: offline ? offlineReason : error instanceof Error ? error.message : String(error) }));
    }
  }

  const atOnce = ({ req }: RouteContext) => req.headers[AT_ONCE_HEADER] !== undefined;

  async function fromOthers<T>(path: string, ctx: RouteContext): Promise<{ answers: Array<[string, T]>; missing: { missingDevices?: Array<{ id: string; name: string }> } }> {
    const others = automations.onlineOrHolding();
    const read = await Promise.all(others.map(async (device) => ({ device, ...await reads.soon<T>(device, path, { atOnce: atOnce(ctx) }) })));
    return {
      answers: read.flatMap(({ device, answer }) => (answer === undefined ? [] : [[device.id, answer] as [string, T]])),
      missing: others.length ? { missingDevices: read.filter(({ missing }) => missing).map(({ device: { id, name } }) => ({ id, name })) } : {},
    };
  }

  function mergedChat({ res }: RouteContext): typeof PASS {
    const view = index.lastRead();
    onJsonBody(res, (body) => {
      const chat = body as Chat;
      if (!Array.isArray(chat?.bots)) return body;
      const emptyTranscript = { messages: [], hasMore: false, activeLeafId: null };
      const bots = remoteBots(view).map((row) => ({ ...shown(row), ...emptyTranscript }));
      const runElsewhere = new Set(bots.map((bot) => bot.id));
      return {
        ...chat,
        bots: inOrder([...chat.bots.filter((bot) => !runElsewhere.has(bot.id)), ...bots].map(withHosted), view),
        sections: view?.sections ?? chat.sections,
        sharedList: listGap(),
        botQueuedMessages: automations.queued(),
        computerControl: { ...automations.computerControl(), ...chat.computerControl },
      };
    });
    return PASS;
  }

  async function transcripts(ctx: RouteContext): Promise<typeof PASS | void> {
    const wanted = (ctx.url.searchParams.get("threads") ?? "").split(",").filter(Boolean);
    const byDevice = new Map<string, string[]>();
    for (const id of wanted) {
      const deviceId = threadElsewhere(id);
      if (deviceId) byDevice.set(deviceId, [...byDevice.get(deviceId) ?? [], id]);
    }
    if (!byDevice.size) return PASS;
    const limit = ctx.url.searchParams.get("limit");
    const read = await Promise.all([...byDevice].map(async ([deviceId, ids]) => ({ deviceId, threads: await askJson<{ threads: unknown[] }>(deviceId, `/api/transcripts?${limit ? `limit=${limit}&` : ""}threads=${ids.join(",")}`, READ_MS).then((answer) => answer.threads, () => null) })));
    const remote = read.flatMap(({ threads }) => threads ?? []);
    const missingDevices = read.filter(({ threads }) => !threads).map(({ deviceId }) => ({ id: deviceId, name: nameOf(deviceId) }));
    const local = wanted.filter((id) => !threadElsewhere(id));
    if (!local.length) return ctx.json(ctx.res, 200, { threads: remote, missingDevices });
    ctx.url.searchParams.set("threads", local.join(","));
    onJsonBody(ctx.res, (body) => ({ ...(body as object), missingDevices, threads: [...((body as { threads?: unknown[] }).threads ?? []), ...remote] }));
    return PASS;
  }

  async function inbox(ctx: RouteContext): Promise<typeof PASS> {
    const { url, res } = ctx;
    const { answers, missing } = await fromOthers<{ rows?: Array<{ id: string; at: number }>; count?: number }>(url.pathname, ctx);
    if (url.pathname === "/api/inbox/count") {
      onJsonBody(res, (body) => ({ ...(body as object), ...missing, count: answers.reduce((sum, [, answer]) => sum + (answer.count ?? 0), (body as { count?: number }).count ?? 0) }));
      return PASS;
    }
    const rows = answers.flatMap(([deviceId, view]) => (view.rows ?? []).map((row) => { inboxLines.set(row.id, deviceId); return row; }));
    onJsonBody(res, (body) => {
      const view = body as { rows?: Array<{ at: number }> };
      return Array.isArray(view.rows) ? { ...view, ...missing, rows: [...view.rows, ...rows].sort((a, b) => b.at - a.at) } : body;
    });
    return PASS;
  }

  async function notifications(ctx: RouteContext): Promise<typeof PASS> {
    const { url, res } = ctx;
    const { answers, missing } = await fromOthers<{ notifications?: NotificationLogEntry[] }>(url.pathname, ctx);
    const theirs = answers.flatMap(([deviceId, view]) => (view.notifications ?? []).map((entry) => { ownedNotification(entry.id, deviceId); return entry; }));
    onJsonBody(res, (body) => {
      const view = body as { notifications?: NotificationLogEntry[] };
      return Array.isArray(view.notifications) ? { ...view, ...missing, notifications: [...view.notifications, ...theirs].sort((a, b) => b.at - a.at) } : body;
    });
    return PASS;
  }

  const notificationsElsewhere: NotificationsElsewhere = {
    async recent() {
      const read = await Promise.all(automations.onlineOrHolding().map(async (device) => ({
        device, view: device.online ? await askJson<{ notifications: NotificationLogEntry[] }>(device.id, "/api/notifications").catch(() => null) : null,
      })));
      for (const { device, view } of read) for (const { id } of view?.notifications ?? []) ownedNotification(id, device.id);
      return { entries: read.flatMap(({ view }) => view?.notifications ?? []), missing: read.filter(({ view }) => !view).map(({ device }) => device.name) };
    },
    async markRead(id) {
      const owner = notificationOwners.get(id);
      const answer = owner ? await ask(owner, "POST", `/api/notifications/${encodeURIComponent(id)}/read`).catch(() => null) : null;
      return answer?.status === 200;
    },
  };

  async function readAllElsewhere(path: string): Promise<typeof PASS> {
    await Promise.all([...onlineOthers()].map((deviceId) => ask(deviceId, "POST", path).catch(() => null)));
    return PASS;
  }

  async function markLine(deviceId: string, { res, path, json }: RouteContext): Promise<void> {
    const answer = await ask(deviceId, "POST", path).catch(() => null);
    if (!answer) return json(res, 502, { error: "That device did not answer." });
    res.writeHead(answer.status, { "content-type": answer.type });
    res.end(answer.status === 200 ? JSON.stringify({ marked: true }) : answer.bytes);
  }

  async function needsYou(ctx: RouteContext): Promise<typeof PASS> {
    const { url, res } = ctx;
    const { answers, missing } = await fromOthers<{ items?: unknown[]; needsYou?: unknown[] }>(`${url.pathname}${url.search}`, ctx);
    const items = answers
      .flatMap(([, answer]) => answer.items ?? answer.needsYou ?? []);
    onJsonBody(res, (body) => {
      const answer = body as { items?: unknown[]; needsYou?: unknown[] };
      if (Array.isArray(answer.items)) return { ...answer, ...missing, items: [...answer.items, ...items] };
      if (Array.isArray(answer.needsYou)) return { ...answer, ...missing, needsYou: [...answer.needsYou, ...items] };
      return body;
    });
    return PASS;
  }

  async function trackedTasks(ctx: RouteContext): Promise<typeof PASS> {
    const { answers, missing } = await fromOthers<{ tasks: TrackedTaskView[] }>(ctx.path, ctx);
    const theirs = answers.flatMap(([, { tasks }]) => tasks);
    onJsonBody(ctx.res, (body) => {
      const { tasks } = body as { tasks?: TrackedTaskView[] };
      return tasks ? { ...missing, tasks: [...tasks, ...theirs] } : body;
    });
    return PASS;
  }

  async function reorder({ req, res, json, readBody }: RouteContext): Promise<void> {
    const body = await readBody(req);
    const botIds: unknown = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every((key) => key === "botIds")
      ? (body as { botIds?: unknown }).botIds : undefined;
    if (!Array.isArray(botIds) || !botIds.length || botIds.some((id) => typeof id !== "string" || !id) || new Set(botIds).size !== botIds.length) {
      return json(res, 400, { error: "botIds must be a non-empty array of distinct bot ids" });
    }
    try {
      await index.placeBotsKeepingOthers(botIds as string[]);
    } catch (error) {
      if (error instanceof DeviceLinkError && error.status === 400) return json(res, 400, { error: error.message });
      return json(res, 503, { error: "Home can't be reached, so the order can't be saved." });
    }
    return json(res, 200, { botIds: everyBot(index.lastRead()).map((bot) => bot.id) });
  }

  async function fromHolder(name: string, { req, res, method, path }: RouteContext): Promise<typeof PASS | void> {
    const known = holders.get(name);
    const others = [...onlineOthers()];
    const answers = await Promise.all((known ? [known] : others).map(async (deviceId) => {
      const work = sendStream(deviceId, method, path, req.headers).then((answer) => ({ deviceId, answer }), () => null);
      const entry = known ? await work : await within(work, READ_MS);
      if (entry !== "late") return entry;
      void work.then((late) => late?.answer.destroy());
      return null;
    }));
    const found = answers.find((entry) => entry && entry.answer.statusCode !== 404);
    for (const entry of answers) if (entry && entry !== found) entry.answer.resume();
    if (!found) return PASS;
    holders.set(name, found.deviceId);
    relayAnswer(found.answer, res);
  }

  function hostOf(botId: string, threadId: string): string | undefined {
    if (hostedHere.botOf(threadId)?.botId === botId) return link.id;
    const row = hostedRows.get(threadId);
    return row && row.botId === botId && row.owner !== link.id && !isOutdated(threadId, row.owner) ? row.owner : undefined;
  }

  function asHostedBot(botId: string, hosted: Wire): Wire {
    const row = here(botId) ? null : remoteBots(index.lastRead()).find((one) => one.id === botId);
    const bot = row ? shown(row) : deps.localBot(botId) as Wire | null;
    const { threadId, messages, hasMore, activeLeafId } = hosted;
    return { ...(bot ? withHosted(bot) : {}), id: botId, threadId, messages, hasMore, activeLeafId };
  }

  async function answerHere(ctx: RouteContext, botId?: string): Promise<void> {
    const body = ctx.method === "GET" || ctx.method === "HEAD" ? undefined : await peekBody(ctx.req);
    const answer = await ownRequest(deps.own, { method: ctx.method, path: `${ctx.path}${ctx.url.search}`, ...(ctx.req.headers["content-type"] ? { type: ctx.req.headers["content-type"] } : {}), ...(body?.length ? { body: body.toString("base64") } : {}) }, botId ? "to its thread here" : "to its bot", deps.person(ctx.auth));
    let bytes = Buffer.from(answer.body, "base64");
    if (botId && answer.type.startsWith("application/json")) {
      const { bot, ...rest } = JSON.parse(bytes.toString("utf8")) as { bot?: Wire };
      if (bot && !here(bot.id)) bytes = Buffer.from(JSON.stringify({ ...rest, bot: asHostedBot(botId, bot) }));
    }
    ctx.res.writeHead(answer.status, { "content-type": answer.type, ...(answer.livesOn ? { [LIVES_ON_HEADER]: answer.livesOn } : {}) });
    ctx.res.end(bytes);
  }

  async function routeByThread(ctx: RouteContext): Promise<typeof PASS | void> {
    const asked = /^\/api\/bots\/([^/]+)(\/.*)$/.exec(ctx.path);
    if (!asked) return PASS;
    const botId = decodeURIComponent(asked[1]!);
    if (!hostedTasks.has(botId) && !hostedHere.hosts(botId)) return PASS;
    const inPath = /^\/tasks\/([^/]+)/.exec(asked[2]!)?.[1];
    let threadId: unknown = inPath === undefined ? undefined : decodeURIComponent(inPath);
    let body: Buffer | undefined;
    if (threadId === undefined) {
      if (ctx.method === "GET" || ctx.method === "HEAD" || !String(ctx.req.headers["content-type"]).startsWith("application/json")) return PASS;
      body = await peekBody(ctx.req);
      try { threadId = (JSON.parse(body.toString("utf8")) as { threadId?: unknown }).threadId; } catch {}
    }
    const host = typeof threadId === "string" ? hostOf(botId, threadId) : undefined;
    const ownOnly = Boolean(ctx.req.headers[OWN_ONLY_HEADER]);
    if (host === link.id) return answerHere(ctx, botId);
    if (host && !ownOnly) return forward(host, ctx);
    if (!body) return PASS;
    const { device: holder, refusal } = ownOnly ? { device: link.id } : await places.whoHas("bot", botId);
    if (refusal) return ctx.json(ctx.res, 409, { error: refusal });
    if (!holder) return PASS;
    return holder === link.id ? answerHere(ctx) : forward(holder, ctx);
  }

  function threadIsHere(threadId: string): boolean {
    const bot = store.botByThread(threadId);
    return Boolean(hostedHere.botOf(threadId) || (bot && here(bot.id)));
  }

  link.handle(movingNow, async ({ ids }) => ({ refusal: deps.movingRefusal(ids), livesOn: ids.map((id) => (here(id) || threadIsHere(id) ? link.id : movedAway(id)?.to)).find(Boolean) }));
  async function askMoved(ids: readonly string[]): Promise<{ refusal?: string; holder?: string; livesOn?: string }> {
    const others = [...onlineOthers()];
    const said = await Promise.all(others.map((device) => link.call(device, movingNow, { ids: [...ids] }, { timeoutMs: MOVING_ASK_MS }).catch(() => null)));
    const holder = others.find((device, at) => said[at]?.livesOn === device);
    return { refusal: said.find((answer) => answer?.refusal)?.refusal ?? undefined, holder, livesOn: holder ?? said.find((answer) => answer?.livesOn)?.livesOn };
  }

  const places = createPlaces({
    askMoved,
    selfId: link.id, devices: link.devices, home: deps.home, listsUnread: () => listGap() !== null, listsIncomplete, readLists: index.readNow, automations, guestHere: hostedHere.hosts, madeThere: (id) => madeThere.get(id),
    lastHolder(subject, id) {
      if (subject === "thread") {
        return threadIsHere(id) ? link.id : owners.threads.get(id) ?? (store.botByThread(id) ? link.id : undefined);
      }
      return here(id) ? link.id : owners.bots.get(id) ?? movedAway(id)?.to ?? (store.bots.some((bot) => bot.id === id) ? link.id : undefined);
    },
  });

  function threadElsewhere(threadId: string): string | undefined {
    const holder = places.holderNow("thread", threadId);
    return holder === link.id ? undefined : holder;
  }

  async function seenAll(ctx: RouteContext): Promise<typeof PASS> {
    const answers = await Promise.all(automations.onlineOrHolding().map(async (device) => {
      const answer = device.online ? await ask(device.id, "POST", ctx.path).catch(() => null) : null;
      return { device, runs: answer?.status === 200 ? (JSON.parse(answer.bytes.toString("utf8")) as { runs: unknown[] }).runs : null };
    }));
    onJsonBody(ctx.res, (body) => ({ ...(body as object), runs: [...((body as { runs?: unknown[] }).runs ?? []), ...answers.flatMap(({ runs }) => runs ?? [])],
      missingDevices: answers.filter(({ runs }) => !runs).map(({ device: { id, name } }) => ({ id, name })) }));
    return PASS;
  }

  const answers = createAnswers({
    self: () => ({ id: link.id, name: link.devices().find((device) => device.self)?.name ?? "this device" }),
    others: automations.onlineOrHolding,
    botHolder: (id) => places.holderNow("bot", id),
    threadElsewhere,
    async ask(deviceId, method, path, body) {
      const { status, type, bytes } = await ask(deviceId, method, path, method === "GET" ? READ_MS : undefined, body);
      return { status, type, bytes };
    },
    changedThere: reads.changedThere,
    async own(ctx, method, path, body) {
      const answer = await ownRequest(deps.own, { method, path, ...(body ? { type: "application/json", body: body.toString("base64") } : {}) }, undefined, deps.person(ctx.auth));
      return { status: answer.status, type: answer.type, bytes: Buffer.from(answer.body, "base64") };
    },
    forward,
  });

  async function several(answer: MergedAnswer, ctx: RouteContext, holders: Holders): Promise<typeof PASS | void> {
    switch (answer) {
      case "automations":
        onJsonBody(ctx.res, await automations.merged(ctx.path, ctx.url.searchParams, atOnce(ctx)));
        return PASS;
      case "seen-all": return seenAll(ctx);
      case "chat": return mergedChat(ctx);
      case "transcripts": return transcripts(ctx);
      case "inbox": return inbox(ctx);
      case "inbox-line": {
        const device = inboxLines.get(ctx.path.split("/")[3]!);
        return device ? markLine(device, ctx) : PASS;
      }
      case "notifications": return notifications(ctx);
      case "notification": {
        const device = notificationOwners.get(ctx.path.split("/")[3]!);
        return device ? forward(device, ctx) : PASS;
      }
      case "read-all": return readAllElsewhere(ctx.path);
      case "needs-you": return needsYou(ctx);
      case "tracked-tasks": return trackedTasks(ctx);
      case "order": return deps.home() ? reorder(ctx) : PASS;
      case "attachment": return attachment(ctx);
      default: return answers[answer](ctx, holders);
    }
  }

  async function attachment(ctx: RouteContext): Promise<typeof PASS | void> {
    const { path, method } = ctx;
    const stored = /^\/api\/attachments\/([\w.-]+)$/.exec(path)?.[1];
    if (stored && (method === "GET" || method === "HEAD") && !existsSync(join(ATTACHMENTS_DIR, stored))) return fromHolder(stored, ctx);
    const thread = method === "POST" || (method === "DELETE" && stored) ? ctx.url.searchParams.get(UPLOAD_THREAD_PARAM) : null;
    const host = thread ? threadElsewhere(thread) : undefined;
    return host ? forward(host, ctx) : PASS;
  }

  function shapeFrame(payload: Record<string, unknown>): Record<string, unknown> | null {
    if (!payload[RELAYED_FIELD]) {
      if (automations.isDeletionOfMovedAutomation(payload)) return null;
      if (payload.kind === "bot.queued") return { ...payload, queues: automations.queued() };
    }
    if (payload.kind === "bot.left") {
      const row = remoteBots(index.lastRead()).find((one) => one.id === payload.botId);
      return row ? { kind: "bot", bot: withHosted(shown(row)), [RELAYED_FIELD]: row.owner } : null;
    }
    if (payload.kind !== "bot") return payload;
    const bot = payload.bot as Wire;
    if (payload[RELAYED_FIELD] || here(bot.id)) return { ...payload, bot: withHosted(bot) };
    if (hostedHere.hosts(bot.id)) return null;
    const row = remoteBots(index.lastRead()).find((one) => one.id === bot.id);
    return row ? { kind: "bot", bot: withHosted(shown(row)), [RELAYED_FIELD]: row.owner } : { ...payload, bot: withHosted(bot) };
  }

  function livesElsewhere({ req, res, path, json }: RouteContext): typeof PASS | void {
    if (req.headers[THREAD_ROUTED_HEADER] === ("to its thread here" satisfies ThreadRouted)) return PASS;
    const inPath = /^\/api\/bots\/([^/]+)/.exec(path)?.[1];
    const threadId = /^\/api\/threads\/([^/]+)/.exec(path)?.[1];
    const botId = inPath ? decodeURIComponent(inPath) : threadId && threadBots.get(decodeURIComponent(threadId));
    const entry = botId ? movedAway(botId) : null;
    if (!entry) return PASS;
    res.setHeader(LIVES_ON_HEADER, entry.to);
    return json(res, 409, { error: livesOn(entry, link.devices().find((device) => device.id === entry.to)?.name ?? "a device that is no longer linked") });
  }

  const routes: RouteHandler = async (ctx) => {
    const { req, path, auth } = ctx;
    if (!path.startsWith("/api/") || !ownerOrAdmin(auth)) return PASS;
    if (!req.headers[THREAD_ROUTED_HEADER] && (await routeByThread(ctx)) !== PASS) return;
    const found = policyFor(ctx.method, path);
    const place = await (req.headers[OWN_ONLY_HEADER] ? places.forThisDeviceOnly(found, ctx) : places.placeOf(found, ctx));
    if ("refused" in place) return ctx.json(ctx.res, place.refused.status, { error: place.refused.error });
    if ("answer" in place) return several(place.answer, ctx, place.holders);
    if (place.device !== link.id) return forward(place.device, ctx);
    if (ctx.method === "POST" && path.endsWith("/messages")) await withAttachmentsHere(req);
    return livesElsewhere(ctx);
  };
  async function otherDeviceOf(botId: string, threadId: string | undefined): Promise<WireDevice | "home-away" | "not-ready" | undefined> {
    const host = threadId === undefined ? undefined : hostOf(botId, threadId);
    const deviceId = host && host !== link.id ? host : (await places.whoHas("bot", botId)).device;
    if (deviceId === link.id) return undefined;
    return link.devices().find((device) => device.id === deviceId) ?? (listGap() !== null ? "home-away" : index.awaitsRows() ? "not-ready" : undefined);
  }
  async function botOnItsDevice(botId: string): Promise<BotThere | undefined> {
    const { device } = await places.whoHas("bot", botId);
    if (device === undefined || device === link.id) return undefined;
    return askJson<{ bot: BotThere }>(device, `/api/bots/${encodeURIComponent(botId)}`).then(({ bot }) => bot, () => undefined);
  }
  function tasksElsewhere(): TaskRow[] {
    const view = index.lastRead();
    return [...remoteBots(view).flatMap(({ tasks }) => tasks ?? []), ...(view?.threads ?? []).flatMap(({ owner, hostedTask }) => hostedTask && owner !== link.id && !isOutdated(hostedTask.threadId, owner) ? [hostedTask] : [])];
  }
  function busyElsewhere(botId: string): boolean | "not known" | undefined {
    const row = remoteBots(index.lastRead()).find((bot) => bot.id === botId);
    return row ? row.busy === true : listsIncomplete() || deps.movedOut.get(botId) ? "not known" : undefined;
  }
  return { routes, index, calls, shapeFrame, busyElsewhere, otherDeviceOf, botOnItsDevice, notificationsElsewhere, copyAttachmentHere, holderOf: async (subject, id) => (await places.whoHas(subject, id)).device, hasBot: (id) => places.holderNow("bot", id) !== undefined, listsIncomplete, botsElsewhere: () => remoteBots(index.lastRead()), tasksElsewhere, onBotChangedElsewhere: (listener) => { botListeners.add(listener); } };
}
