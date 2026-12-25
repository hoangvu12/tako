import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

import type { StaysBehind } from "../../../packages/shared/device-move.ts";
import { createCloudSend, type CloudSendSession } from "../../desktop/cloud-send.mjs";
import { botMoveRefusal, createBotMoves, type BotMovesDeps } from "../bot-moves.ts";
import { CHAT_ATTACHMENT } from "../cloud-send-chats.ts";
import { ATTACHMENTS_DIR } from "../attachments.ts";
import type { AutoChoice } from "../computers/auto-computer.ts";
import type { MovingBot } from "../device-bots/moving-bots.ts";
import { deviceSupports, ONE_SKILL_LIST } from "../device-bots/serve.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { pressedByPerson } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BotRecord, Store } from "../store.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { moveAbandon, moveBegin, moveChats, moveDone, moveFiles, moveJoin, moveLive, movePart, moveRequest, nameHere, PARCEL_UPLOAD, UNANSWERED_MS, updateFirst } from "./link-routes.ts";
import { chatsToCarry, pagesShown } from "./chats.ts";
import { stageMainBot } from "./main-bot-parcel.ts";
import { memoryRowsOf } from "./memory-rows.ts";
import type { Parcels } from "./parcel.ts";
import { leaveForGood, type LeaveDeps, type MovedOutEntries } from "./moved-out.ts";
import { openSelfApi, type SelfApi, type SelfSessions } from "./self-api.ts";
import { movePlan, staysBehindText, notYetTold } from "./stays-behind.ts";
import { savedById } from "./saved-by-id.ts";
import { asideFolder, asideName, asideNotNeeded, removeOldAsides, setFoldersAside, writeAside } from "./set-aside.ts";
import { bytesOf, wholeFolder } from "./whole-folder.ts";
import { designsFolder, documentsFolder, foldersBesideChats, foldersOf, singleFilesOf } from "./places.ts";

export interface SendDeps extends Omit<BotMovesDeps, "now" | "store" | "waits"> {
  store: BotMovesDeps["store"] & LeaveDeps["store"] & Pick<Store, "messagesFor" | "activeLeaf">;
  movedOut: MovedOutEntries;
  link: Pick<DeviceLink, "id" | "devices" | "call">;
  sessions: SelfSessions;
  loopbackUrl: string;
  dataDir: string;
  openJob(botId: string): { title: string; peer: string } | undefined;
  computerRefusal(botId: string, threadId: string, deviceId: string): string | null;
  desktopManaged: boolean;
  autoChoice(botId: string): AutoChoice | undefined;
  parcels: Pick<Parcels, "pack">;
  staysBehind(bot: BotRecord, deviceId: string, joinsMainBot?: boolean): Promise<StaysBehind[]>;
  closeFiles(botId: string): Promise<void>;
  stopUsing(botId: string): Promise<void>;
  joined(botId: string, main: { ownerDeviceId: string; botId: string }): Promise<void>;
  tell(botId: string, text: string): void;
  notify(bot: { id: string; name: string; threadId: string }, text: string): void;
}

const VERSION_MS = 10_000;
const PART_BYTES = 512 * 1024;
const REQUEST_MS = 120_000;
const FILES_MS = 15 * 60_000;
const ANSWER_MS = Math.min(60_000, UNANSWERED_MS);
const ANSWER_POLL_MS = 1_000;
const CHECK_PASSES = 3;
const BUSY_POLL_MS = 2_000;
const BUSY_WAIT_MS = 120_000;
const RETRY_MS = 30_000;
const DEVICE_SEEN_MS = 2_000;

const going = { to: z.string(), name: z.string(), into: z.string().optional() };
const journalSchema = z.discriminatedUnion("phase", [
  z.object({ ...going, phase: z.literal("copy") }),
  z.object({ ...going, phase: z.literal("left"), at: z.number(), bot: z.object({ id: z.string(), name: z.string(), threadId: z.string(), section: z.string().optional() }), things: z.array(z.string()), aside: z.string(), told: z.literal(true).optional() }),
  z.object({ ...going, phase: z.literal("abandon"), bot: z.string() }),
]);
const abandonKey = (bot: string, to: string) => `${bot}@${to}`;
const moveSchema = z.object({ deviceId: z.string().min(1).max(128), confirm: z.string().max(64).optional() });
export type MoveView = { state: "moving" | "moved" | "failed"; device: { id: string; name: string }; error?: string };

const sentence = (error: unknown) => (error instanceof Error && error.message.trim() ? error.message.trim().slice(0, 300) : "The move stopped.");

export function createDeviceMoveSender(deps: SendDeps): { routes: RouteHandler; moveTakoTo(bot: string, deviceId: string, approved: { at: number; list: readonly StaysBehind[] }, into?: string): void; start(): void; leaving(): MovingBot[] } {
  const { entries: journal, save } = savedById(join(deps.dataDir, "device-moves-out.json"), journalSchema);
  const outcomes = new Map<string, MoveView>();
  const running = new Map<string, Promise<void>>();
  const takoStopped = new Map<string, { deviceId: string; approvedAt: number; until: number }>();
  const moves = createBotMoves({ ...deps, waits: () => null, takoMoves: true });

  const whileThere: typeof deps.link.call = async (to, route, input, options) => {
    let watch: ReturnType<typeof setInterval> | undefined;
    let lastSeen = Date.now();
    const stayedAway = new Promise<never>((_resolve, reject) => {
      watch = setInterval(() => {
        if (deps.link.devices().some((device) => device.id === to && device.online)) lastSeen = Date.now();
        else if (Date.now() - lastSeen >= ANSWER_MS) reject(new DeviceLinkError(504, "The device stayed offline."));
      }, ANSWER_POLL_MS);
    });
    try { return await Promise.race([deps.link.call(to, route, input, options), stayedAway]); } finally { clearInterval(watch); }
  };

  function failFastSession(to: string, bot: string): CloudSendSession & { lost(): DeviceLinkError | null; stage(upload: string, data: Buffer | AsyncIterable<Buffer>): Promise<void> } {
    let lost: DeviceLinkError | null = null;
    const call: typeof deps.link.call = async (...args) => {
      if (lost) throw lost;
      try { return await whileThere(...args); } catch (error) {
        if (error instanceof DeviceLinkError && error.status === 504) lost = error;
        throw error;
      }
    };
    const request = async (input: { method: string; route: string; json?: unknown; bytes?: string; upload?: string; type?: string }) => {
      const answer = await call(to, moveRequest, { bot, ...input, method: input.method as "GET" }, { timeoutMs: REQUEST_MS });
      return { status: answer.status, ok: answer.status >= 200 && answer.status < 300, body: answer.body as any };
    };
    const stage = async (upload: string, data: Buffer | AsyncIterable<Buffer>) => {
      let offset = 0;
      const send = async (part: Buffer) => {
        await call(to, movePart, { bot, upload, offset, data: part.toString("base64") }, { timeoutMs: REQUEST_MS });
        offset += part.length;
      };
      if (Buffer.isBuffer(data)) while (offset < data.length) await send(data.subarray(offset, offset + PART_BYTES));
      else for await (const part of data) await send(part);
      if (!offset) await send(Buffer.alloc(0));
    };
    const staged = async (method: string, route: string, data: Buffer, type: string) => {
      const upload = randomUUID();
      await stage(upload, data);
      return request({ method, route, upload, type });
    };
    return {
      stage,
      lost: () => lost,
      call: (method, route, body) => {
        if (body === undefined) return request({ method, route });
        const text = Buffer.from(JSON.stringify(body));
        return text.length <= PART_BYTES ? request({ method, route, json: body }) : staged(method, route, text, "application/json");
      },
      upload: (route, bytes, type) => bytes.length <= PART_BYTES
        ? request({ method: "POST", route, bytes: Buffer.from(bytes).toString("base64"), type })
        : staged("POST", route, Buffer.from(bytes), type),
      close: async () => {},
    };
  }

  async function hold(bot: string, team: { id: string; name: string }): Promise<void> {
    for (const deadline = Date.now() + BUSY_WAIT_MS; ;) {
      const answer = await moves.hold(bot, team);
      if ("movedTo" in answer) return;
      if ("refused" in answer) throw new Error(answer.refused);
      if (Date.now() > deadline) throw new Error(`${answer.busy} kept working, so it did not move. Try again when it is done.`);
      await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS));
    }
  }

  async function abandon(key: string, bot: string, to: string): Promise<void> {
    try {
      await deps.link.call(to, moveAbandon, { bot }, { timeoutMs: REQUEST_MS });
    } catch (error) {
      if (!(error instanceof DeviceLinkError && error.status === 409)) return;
    }
    journal.delete(key);
    save();
  }

  async function failed(bot: string, error: unknown): Promise<void> {
    const move = journal.get(bot)!;
    await moves.release(bot);
    console.warn(`device move: ${bot} did not move to ${move.name}: ${sentence(error)}`);
    outcomes.set(bot, { state: "failed", device: { id: move.to, name: move.name }, error: sentence(error) });
    const record = deps.store.bot(bot);
    if (record) {
      const language = conversationLanguage(record.threadId);
      const unanswered = error instanceof DeviceLinkError && (error.status === 503 || error.status === 504);
      const why = unanswered ? serverLine(language, "server.moves.unanswered", { device: move.name }) : sentence(error);
      deps.tell(bot, serverLine(language, "server.moves.failed", { bot: record.name, device: move.name, here: nameHere(deps.link), why }));
    }
    const key = abandonKey(bot, move.to);
    journal.set(key, { to: move.to, name: move.name, phase: "abandon", bot });
    journal.delete(bot);
    save();
    go(key, () => abandon(key, bot, move.to));
  }

  async function answered(call: () => Promise<unknown>): Promise<void> {
    for (const deadline = Date.now() + ANSWER_MS; ;) {
      try { return void await call(); } catch (error) {
        const mayComeBack = error instanceof DeviceLinkError && (error.status === 503 || error.status === 504);
        if (!mayComeBack || Date.now() > deadline) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, ANSWER_POLL_MS));
    }
  }

  async function handOver(bot: string, folder: string, parcel: { waits: ReadonlyArray<{ id: string }> }): Promise<void> {
    const move = journal.get(bot)!;
    const record = deps.store.bot(bot)!;
    const list = record.defaultBot ? await deps.staysBehind(record, move.to, move.into !== undefined) : [];
    const stayedBehind = staysBehindText(list, conversationLanguage(record.threadId));
    const on = (record.movedTo?.held ?? []).filter((key) => key.startsWith("routine:"));
    const computer = { computer: record.computer, vpsAlias: record.vpsAlias, auto: deps.autoChoice(bot) };
    await answered(() => (move.into
      ? whileThere(move.to, moveJoin, { bot, into: move.into, folder, stayedBehind }, { timeoutMs: REQUEST_MS })
      : whileThere(move.to, moveDone, { bot, folder, on, computer, stayedBehind }, { timeoutMs: REQUEST_MS })));
    const { id, name, threadId } = record;
    const routines = (deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === bot);
    const aside = asideName(name);
    writeAside(deps.dataDir, aside, {
      bot: record,
      chats: (record.tasks ?? []).map((chat) => ({ threadId: chat.threadId, title: chat.title, messages: deps.store.messagesFor(chat.threadId) })),
      routines,
      memory: memoryRowsOf(bot),
      rest: parcel,
    });
    journal.set(bot, { ...move, phase: "left", at: Date.now(), bot: { id, name, threadId, section: record.section }, things: [...(record.tasks ?? []).map((chat) => chat.threadId), ...[...parcel.waits, ...routines].map((one) => one.id)], aside });
    save();
  }

  async function leave(bot: string): Promise<void> {
    const move = journal.get(bot);
    if (move?.phase !== "left") return;
    const team = { id: move.to, name: move.name };
    const say = (line: "server.moves.leftUnanswered" | "server.moves.leftConfirmed" | "server.moves.leftLost") => deps.notify(move.bot, serverLine(conversationLanguage(move.bot.threadId), line, { bot: move.bot.name, device: move.name, here: nameHere(deps.link), folder: asideFolder(deps.dataDir, move.aside) }));
    const settle = (view: MoveView) => { journal.delete(bot); save(); outcomes.set(bot, view); };
    try {
      const record = deps.store.bot(bot);
      if (record?.movedTo?.team.id === move.to) {
        await deps.stopUsing(bot);
        setFoldersAside(deps.dataDir, move.aside, [...(move.into ? foldersBesideChats(bot) : foldersOf(bot)), ...singleFilesOf(bot)]);
        if (move.into) await deps.joined(bot, { ownerDeviceId: move.to, botId: move.into }).catch((error: unknown) => { throw new Error(sentence(error)); });
        else leaveForGood(deps, record, move.to, Date.now());
      }
      await deps.link.call(move.to, moveLive, { bot }, { timeoutMs: REQUEST_MS });
    } catch (error) {
      if (error instanceof DeviceLinkError && error.status === 409) {
        say("server.moves.leftLost");
        return settle({ state: "failed", device: team, error: sentence(error) });
      }
      if (move.told || Date.now() - move.at < UNANSWERED_MS) return;
      say("server.moves.leftUnanswered");
      journal.set(bot, { ...move, told: true });
      return save();
    }
    asideNotNeeded(deps.dataDir, move.aside);
    settle({ state: "moved", device: team });
    if (move.told) say("server.moves.leftConfirmed");
  }

  type Team = { id: string; name: string };
  async function refuseOlder(team: Team): Promise<void> {
    if (!await deviceSupports(deps.link, team.id, ONE_SKILL_LIST, VERSION_MS)) throw new Error(updateFirst(team.name));
  }

  type MoveSession = ReturnType<typeof failFastSession>;

  async function refuseNews(bot: string, team: Team, told: readonly StaysBehind[], joinsMainBot: boolean): Promise<void> {
    const news = notYetTold(await deps.staysBehind(deps.store.bot(bot)!, team.id, joinsMainBot), told);
    if (news.length) throw new Error(`Something new would not move along. Start the move again to see the whole list. ${staysBehindText(news)}`);
  }

  async function sendFolder(bot: string, team: Team, link: MoveSession, folders: readonly string[], besides: readonly string[] = []): Promise<string> {
    const list = await wholeFolder(deps.dataDir, folders, besides);
    const folder = randomUUID();
    await link.stage(folder, Buffer.from(JSON.stringify(list)));
    const arrivedOnce = new Set<number>();
    for (let sent: { upload: string; files: number[] } | undefined; ;) {
      const { missing } = await whileThere(team.id, moveFiles, { bot, folder, sent }, { timeoutMs: FILES_MS });
      if (!missing.length) return folder;
      if (missing.some((index) => arrivedOnce.has(index))) throw new Error(`Some of the bot's files did not reach ${team.name}.`);
      for (const index of missing) arrivedOnce.add(index);
      sent = { upload: randomUUID(), files: missing };
      await link.stage(sent.upload, bytesOf(deps.dataDir, missing.map((index) => list.files[index]!), PART_BYTES));
    }
  }

  async function sendChats(bot: string, team: Team, link: MoveSession): Promise<void> {
    const list = await chatsToCarry(deps.store, deps.store.bot(bot)!, deps.dataDir);
    const chats = randomUUID();
    await link.stage(chats, Buffer.from(JSON.stringify(list)));
    const send = (sent?: Array<{ threadId: string; upload: string }>) => whileThere(team.id, moveChats, { bot, chats, sent }, { timeoutMs: FILES_MS });
    const { differ, attachments } = await send();
    if (!differ.length && !attachments.length) return;
    for (const name of attachments) await link.upload(`${CHAT_ATTACHMENT}${name}`, await readFile(join(ATTACHMENTS_DIR, name)), "application/octet-stream");
    const sent = [];
    for (const threadId of differ) {
      const upload = randomUUID();
      await link.stage(upload, Buffer.from(JSON.stringify(deps.store.messagesFor(threadId))));
      sent.push({ threadId, upload });
    }
    const still = await send(sent);
    if (still.differ.length || still.attachments.length) throw new Error(`Some of the bot's chats did not reach ${team.name} as they are.`);
  }

  async function copiedParcel(bot: string, team: Team, link: MoveSession, self: SelfApi, told: readonly StaysBehind[]) {
    const engine = createCloudSend({
      local: (route, init) => self.fetch(init?.method ?? "GET", route),
      cloud: {
        origin: () => `http://${team.id}`,
        open: async () => link,
      },
      store: { read: () => null, write: () => {} },
      bot,
    });
    const sendAll = async () => {
      for (let pass = 1; ; pass++) {
        const { result } = await engine.send();
        const gone = link.lost();
        if (gone) throw gone;
        const noFiles = result.failed.find((failure) => failure.key === "files");
        if (!noFiles) return;
        if (pass === CHECK_PASSES) throw new Error(noFiles.error);
      }
    };
    await sendAll();
    await sendFolder(bot, team, link, foldersOf(bot)).catch((error: unknown) => {
      if (error instanceof DeviceLinkError) throw error;
      console.warn(`device move: ${bot}'s files changed while they were copied: ${sentence(error)}`);
    });
    await hold(bot, team);
    await refuseNews(bot, team, told, false);
    await sendAll();
    let report = await engine.check();
    for (let pass = 1; !report.ok && pass < CHECK_PASSES; pass++) {
      await sendAll();
      report = await engine.check();
    }
    if (!report.ok) throw new Error(`Some of the bot did not reach ${team.name}.`);
    await sendChats(bot, team, link);
    const parcel = await deps.parcels.pack(bot, team.id);
    await deps.closeFiles(bot);
    const singleFiles = singleFilesOf(bot).filter((path) => existsSync(join(deps.dataDir, path)));
    return { parcel, folder: await sendFolder(bot, team, link, foldersOf(bot), [...singleFiles, ...pagesShown(deps.store, deps.store.bot(bot)!, deps.dataDir)]) };
  }

  async function joinedParcel(bot: string, team: Team, link: MoveSession, self: SelfApi, told: readonly StaysBehind[]) {
    await hold(bot, team);
    await refuseNews(bot, team, told, true);
    const routines = (deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === bot && routine.target === "bot");
    const folder = await sendFolder(bot, team, link, [`workspaces/${bot}`, documentsFolder(bot), designsFolder(bot)]);
    const parcel = await stageMainBot({ bot: deps.store.bot(bot)!, to: team.id, dataDir: deps.dataDir, routines, parcels: deps.parcels, self, stage: link.stage });
    return { parcel, folder };
  }

  async function run(bot: string, told: readonly StaysBehind[]): Promise<void> {
    const move = journal.get(bot)!;
    const team = { id: move.to, name: move.name };
    const self = openSelfApi(deps.loopbackUrl, deps.sessions);
    try {
      await running.get(abandonKey(bot, move.to));
      await refuseOlder(team);
      await whileThere(move.to, moveBegin, { bot, into: move.into, carriesSkills: true }, { timeoutMs: REQUEST_MS });
      const link = failFastSession(move.to, bot);
      const { parcel, folder } = move.into ? await joinedParcel(bot, team, link, self, told) : await copiedParcel(bot, team, link, self, told);
      await link.stage(PARCEL_UPLOAD, Buffer.from(JSON.stringify(parcel)));
      await handOver(bot, folder, parcel);
    } catch (error) {
      return failed(bot, error);
    } finally {
      self.close();
    }
    await leave(bot);
  }

  const go = (bot: string, work: () => Promise<void>) => {
    if (running.has(bot)) return;
    running.set(bot, work().catch((error: unknown) => console.error(`device move: ${sentence(error)}`)).finally(() => running.delete(bot)));
  };

  const start = () => {
    for (const [bot, move] of journal) if (move.phase === "copy") go(bot, () => failed(bot, new Error("This device restarted during the move.")));
  };
  setInterval(() => {
    for (const [bot, { deviceId }] of takoStopped) if (!deps.link.devices().some((device) => device.id === deviceId && device.online)) takoStopped.delete(bot);
  }, DEVICE_SEEN_MS).unref();
  setInterval(() => {
    removeOldAsides(deps.dataDir);
    for (const [key, move] of journal) {
      if (move.phase === "abandon") go(key, () => abandon(key, move.bot, move.to));
      else if (move.phase === "left") go(key, () => leave(key));
    }
  }, Math.min(RETRY_MS, UNANSWERED_MS)).unref();

  const view = (bot: string): MoveView | null => {
    const move = journal.get(bot);
    return move ? { state: "moving", device: { id: move.to, name: move.name } } : outcomes.get(bot) ?? null;
  };

  const begin = (bot: string, device: Team, into?: string) => {
    journal.delete(abandonKey(bot, device.id));
    journal.set(bot, { to: device.id, name: device.name, phase: "copy", into });
    save();
    outcomes.delete(bot);
  };

  function askAgain(record: BotRecord, device: Team, list: readonly StaysBehind[]): void {
    const language = conversationLanguage(record.threadId);
    const text = serverLine(language, "server.moves.asksAgain", { bot: record.name, device: device.name, list: staysBehindText(list, language) });
    if (!deps.store.messagesFor(record.threadId).some((message) => message.tool?.name === `notice: ${text}`)) deps.tell(record.id, text);
  }

  const moveTakoTo = (bot: string, deviceId: string, approved: { at: number; list: readonly StaysBehind[] }, into?: string) => {
    const stopped = takoStopped.get(bot);
    if (stopped?.deviceId === deviceId && stopped.approvedAt === approved.at && Date.now() < stopped.until) return;
    const device = deps.link.devices().find((candidate) => candidate.id === deviceId && candidate.online);
    if (!device || journal.has(bot) || deps.busy(bot)) return;
    go(bot, async () => {
      const stopFor = (ms: number) => takoStopped.set(bot, { deviceId, approvedAt: approved.at, until: Date.now() + ms });
      stopFor(RETRY_MS);
      const record = deps.store.bot(bot)!;
      const list = await deps.staysBehind(record, deviceId, into !== undefined);
      if (notYetTold(list, approved.list).length) return askAgain(record, device, list);
      begin(bot, device, into);
      await run(bot, approved.list);
      if (outcomes.get(bot)?.state === "failed") stopFor(Infinity);
    });
  };

  const routes: RouteHandler = async ({ req, res, url, path, method, auth, json, readBody }) => {
    const [, bot, plans] = /^\/api\/device-moves\/([\w-]{1,128})(\/plan)?$/u.exec(path) ?? [];
    if (!bot) return PASS;
    if (method === "GET" && !plans) return json(res, 200, { move: view(bot) });
    if (plans ? method !== "GET" : method !== "POST") return json(res, 405, { error: "method not allowed" });
    const asked = moveSchema.safeParse(plans ? { deviceId: url.searchParams.get("deviceId") } : await readBody(req, 4_096));
    if (!asked.success) return json(res, 400, { error: "send { deviceId }" });
    const { deviceId, confirm } = asked.data;
    const refusal = (): { status: number; error: string } | null => {
      const record = deps.store.bot(bot);
      if (!record) return { status: 404, error: "No such bot." };
      const device = deps.link.devices().find((candidate) => candidate.id === deviceId);
      if (!device) return { status: 404, error: "No such device." };
      if (device.self) return { status: 400, error: `${record.name} is on ${device.name} already.` };
      if (!device.online) return { status: 409, error: `${whyNotOnline(device)} A bot moves only to a device Tako can reach.` };
      const kept = pressedByPerson(auth, req, deps.desktopManaged) ? null : deps.computerRefusal(bot, record.threadId, deviceId);
      if (kept) return { status: 403, error: kept };
      if (record.defaultBot) return { status: 409, error: `${record.name} is this device's own bot, so it stays here.` };
      const job = deps.openJob(bot);
      if (job) return { status: 409, error: `${record.name} has an open job with ${job.peer}, "${job.title}". It can move once that is done or stopped.` };
      const under = journal.get(bot);
      const moving = under ? `${record.name} is moving to ${under.name}.` : botMoveRefusal(record);
      return moving ? { status: 409, error: moving } : null;
    };
    const early = refusal();
    if (early) return json(res, early.status, { error: early.error });
    try { await refuseOlder(deps.link.devices().find((candidate) => candidate.id === deviceId)!); } catch (error) { return json(res, 409, { error: sentence(error) }); }
    const plan = movePlan(await deps.staysBehind(deps.store.bot(bot)!, deviceId));
    if (plans) return json(res, 200, plan);
    const late = refusal();
    if (late) return json(res, late.status, { error: late.error });
    if (plan.staysBehind.length && confirm !== plan.confirm) return json(res, 409, { error: `Some things can't move along: ${staysBehindText(plan.staysBehind)}`, ...plan });
    begin(bot, deps.link.devices().find((candidate) => candidate.id === deviceId)!);
    go(bot, () => run(bot, plan.staysBehind));
    return json(res, 202, { move: view(bot) });
  };
  const leaving = (): MovingBot[] => [...journal.values()].flatMap((move) => (move.phase === "left"
    ? [{ id: move.bot.id, name: move.bot.name, section: move.bot.section, things: move.things, movedTo: { state: "moving" as const, team: { id: move.to, name: move.name }, at: move.at } }] : []));

  return { routes, moveTakoTo, start, leaving };
}
