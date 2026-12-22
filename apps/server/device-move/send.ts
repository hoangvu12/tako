import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";

import type { StaysBehind } from "../../../packages/shared/device-move.ts";
import { createCloudSend, type CloudSendSession } from "../../desktop/cloud-send.mjs";
import { readSavedStateOrEmpty, writeFileAtomic } from "../atomic.ts";
import { botMoveRefusal, createBotMoves, type BotMovesDeps } from "../bot-moves.ts";
import type { AutoChoice } from "../computers/auto-computer.ts";
import { deviceSupports, MOVES_WHOLE_BOTS } from "../device-bots/serve.ts";
import { whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { BotRecord, Store } from "../store.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { moveAbandon, moveBegin, moveDone, moveJoin, movePart, moveRequest, nameHere, PARCEL_UPLOAD, updateFirst } from "./link-routes.ts";
import { stageMainBot } from "./main-bot-parcel.ts";
import type { Parcels } from "./parcel.ts";
import { leaveForGood, type LeaveDeps, type MovedOutEntries } from "./moved-out.ts";
import { openSelfApi, type SelfApi, type SelfSessions } from "./self-api.ts";
import { movePlan, staysBehindText, notYetTold } from "./stays-behind.ts";

export interface SendDeps extends Omit<BotMovesDeps, "now" | "store" | "waits"> {
  store: BotMovesDeps["store"] & LeaveDeps["store"] & Pick<Store, "messagesFor">;
  movedOut: MovedOutEntries;
  link: Pick<DeviceLink, "id" | "devices" | "call">;
  sessions: SelfSessions;
  loopbackUrl: string;
  dataDir: string;
  autoChoice(botId: string): AutoChoice | undefined;
  parcels: Pick<Parcels, "pack">;
  staysBehind(bot: BotRecord, deviceId: string, joinsMainBot?: boolean): Promise<StaysBehind[]>;
  joined(botId: string, main: { ownerDeviceId: string; botId: string }): Promise<void>;
  tell(botId: string, text: string): void;
}

const VERSION_MS = 10_000;
const PART_BYTES = 512 * 1024;
const REQUEST_MS = 120_000;
const CHECK_PASSES = 3;
const BUSY_POLL_MS = 2_000;
const BUSY_WAIT_MS = 120_000;
const RETRY_MS = 30_000;
const DEVICE_SEEN_MS = 2_000;

const journalSchema = z.record(z.string(), z.object({ to: z.string(), name: z.string(), phase: z.enum(["copy", "switch", "abandon"]), into: z.string().optional() }));
const moveSchema = z.object({ deviceId: z.string().min(1).max(128), confirm: z.string().max(64).optional() });
export type MoveView = { state: "moving" | "moved" | "failed"; device: { id: string; name: string }; error?: string };

const sentence = (error: unknown) => (error instanceof Error && error.message.trim() ? error.message.trim().slice(0, 300) : "The move stopped.");

export function createDeviceMoveSender(deps: SendDeps): { routes: RouteHandler; moveDuskTo(bot: string, deviceId: string, approved: { at: number; list: readonly StaysBehind[] }, into?: string): void } {
  const file = join(deps.dataDir, "device-moves-out.json");
  const journal = new Map(Object.entries(readSavedStateOrEmpty(file, journalSchema, {})));
  const save = () => writeFileAtomic(file, `${JSON.stringify(Object.fromEntries(journal))}\n`, { mode: 0o600 });
  const outcomes = new Map<string, MoveView>();
  const running = new Set<string>();
  const duskStopped = new Map<string, { deviceId: string; approvedAt: number; until: number }>();
  const moves = createBotMoves({ ...deps, waits: () => null, duskMoves: true });

  function failFastSession(to: string, bot: string): CloudSendSession & { lost(): DeviceLinkError | null; stage(upload: string, data: Buffer | AsyncIterable<Buffer>): Promise<void> } {
    let lost: DeviceLinkError | null = null;
    const call: typeof deps.link.call = async (...args) => {
      if (lost) throw lost;
      try { return await deps.link.call(...args); } catch (error) {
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

  function settle(bot: string, view: MoveView): void {
    journal.delete(bot);
    save();
    outcomes.set(bot, view);
  }

  async function abandon(bot: string): Promise<void> {
    const move = journal.get(bot)!;
    try {
      await deps.link.call(move.to, moveAbandon, { bot }, { timeoutMs: REQUEST_MS });
      journal.delete(bot);
      save();
    } catch {
      journal.set(bot, { ...move, phase: "abandon" });
      save();
    }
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
    await abandon(bot);
  }

  async function finish(bot: string): Promise<void> {
    const move = journal.get(bot)!;
    const team = { id: move.to, name: move.name };
    const record = deps.store.bot(bot);
    const on = (record?.movedTo?.held ?? []).filter((key) => key.startsWith("routine:"));
    const computer = { computer: record?.computer, vpsAlias: record?.vpsAlias, auto: deps.autoChoice(bot) };
    try {
      const list = record?.defaultBot ? await deps.staysBehind(record, move.to, move.into !== undefined) : [];
      const stayedBehind = staysBehindText(list, record ? conversationLanguage(record.threadId) : undefined);
      if (move.into) await deps.link.call(move.to, moveJoin, { bot, into: move.into, on, stayedBehind }, { timeoutMs: REQUEST_MS });
      else await deps.link.call(move.to, moveDone, { bot, on, computer, stayedBehind }, { timeoutMs: REQUEST_MS });
    } catch (error) {
      const arrivalGone = error instanceof DeviceLinkError && error.status === 409;
      if (arrivalGone) return failed(bot, error);
      return;
    }
    if (record && move.into) await deps.joined(bot, { ownerDeviceId: move.to, botId: move.into });
    else if (record) leaveForGood(deps, record, move.to, Date.now());
    settle(bot, { state: "moved", device: team });
  }

  type Team = { id: string; name: string };
  async function refuseOlder(team: Team): Promise<void> {
    if (!await deviceSupports(deps.link, team.id, MOVES_WHOLE_BOTS, VERSION_MS)) throw new Error(updateFirst(team.name));
  }

  type MoveSession = ReturnType<typeof failFastSession>;

  async function refuseNews(bot: string, team: Team, told: readonly StaysBehind[], joinsMainBot: boolean): Promise<void> {
    const news = notYetTold(await deps.staysBehind(deps.store.bot(bot)!, team.id, joinsMainBot), told);
    if (news.length) throw new Error(`Something new would not move along. Start the move again to see the whole list. ${staysBehindText(news)}`);
  }

  async function copiedParcel(bot: string, team: Team, link: MoveSession, self: SelfApi, told: readonly StaysBehind[]) {
    const engine = createCloudSend({
      local: (route, init) => self.fetch(init?.method ?? "GET", route),
      cloud: {
        origin: () => `http://${team.id}`,
        asleep: () => false,
        read: async (route) => { const answer = await link.call("GET", route); return Response.json(answer.body, { status: answer.status }); },
        open: async () => link,
      },
      handoff: async () => { throw new Error("A bot moving between devices carries no secrets."); },
      store: { read: () => null, write: () => {} },
      bot,
    });
    await engine.send({ reason: "move" });
    const gone = link.lost();
    if (gone) throw gone;
    await hold(bot, team);
    await refuseNews(bot, team, told, false);
    await engine.send({ reason: "move", final: true });
    let report = await engine.check();
    for (let pass = 1; !report.ok && pass < CHECK_PASSES; pass++) {
      await engine.send({ reason: "move", final: true });
      report = await engine.check();
    }
    if (!report.ok) throw new Error(`Some of the bot did not reach ${team.name}.`);
    return deps.parcels.pack(bot, team.id);
  }

  async function joinedParcel(bot: string, team: Team, link: MoveSession, self: SelfApi, told: readonly StaysBehind[]) {
    await hold(bot, team);
    await refuseNews(bot, team, told, true);
    const routines = (deps.routines()?.listRoutines() ?? []).filter((routine) => routine.botId === bot && routine.target === "bot");
    return stageMainBot({ bot: deps.store.bot(bot)!, to: team.id, dataDir: deps.dataDir, routines, parcels: deps.parcels, self, stage: link.stage });
  }

  async function run(bot: string, told: readonly StaysBehind[]): Promise<void> {
    const move = journal.get(bot)!;
    const team = { id: move.to, name: move.name };
    const self = openSelfApi(deps.loopbackUrl, deps.sessions);
    try {
      await refuseOlder(team);
      await deps.link.call(move.to, moveBegin, { bot, sendsParcel: true }, { timeoutMs: REQUEST_MS });
      const link = failFastSession(move.to, bot);
      const parcel = move.into ? await joinedParcel(bot, team, link, self, told) : await copiedParcel(bot, team, link, self, told);
      await link.stage(PARCEL_UPLOAD, Buffer.from(JSON.stringify(parcel)));
    } catch (error) {
      return failed(bot, error);
    } finally {
      self.close();
    }
    journal.set(bot, { ...move, phase: "switch" });
    save();
    await finish(bot);
  }

  const go = (bot: string, work: () => Promise<void>) => {
    if (running.has(bot)) return;
    running.add(bot);
    void work().catch((error: unknown) => console.error(`device move: ${sentence(error)}`)).finally(() => running.delete(bot));
  };

  for (const [bot, move] of journal) {
    if (move.phase !== "copy") continue;
    go(bot, () => failed(bot, new Error("This device restarted during the move.")));
  }
  setInterval(() => {
    for (const [bot, { deviceId }] of duskStopped) if (!deps.link.devices().some((device) => device.id === deviceId && device.online)) duskStopped.delete(bot);
  }, DEVICE_SEEN_MS).unref();
  setInterval(() => {
    for (const [bot, move] of journal) {
      if (move.phase === "abandon") go(bot, () => abandon(bot));
      else if (move.phase === "switch") go(bot, () => finish(bot));
    }
  }, RETRY_MS).unref();

  const view = (bot: string): MoveView | null => {
    const move = journal.get(bot);
    return move && move.phase !== "abandon" ? { state: "moving", device: { id: move.to, name: move.name } } : outcomes.get(bot) ?? null;
  };

  const begin = (bot: string, device: Team, into?: string) => {
    journal.set(bot, { to: device.id, name: device.name, phase: "copy", into });
    save();
    outcomes.delete(bot);
  };

  function askAgain(record: BotRecord, device: Team, list: readonly StaysBehind[]): void {
    const language = conversationLanguage(record.threadId);
    const text = serverLine(language, "server.moves.asksAgain", { bot: record.name, device: device.name, list: staysBehindText(list, language) });
    if (!deps.store.messagesFor(record.threadId).some((message) => message.tool?.name === `notice: ${text}`)) deps.tell(record.id, text);
  }

  const moveDuskTo = (bot: string, deviceId: string, approved: { at: number; list: readonly StaysBehind[] }, into?: string) => {
    const stopped = duskStopped.get(bot);
    if (stopped?.deviceId === deviceId && stopped.approvedAt === approved.at && Date.now() < stopped.until) return;
    const device = deps.link.devices().find((candidate) => candidate.id === deviceId && candidate.online);
    if (!device || journal.has(bot) || deps.busy(bot)) return;
    go(bot, async () => {
      const stopFor = (ms: number) => duskStopped.set(bot, { deviceId, approvedAt: approved.at, until: Date.now() + ms });
      stopFor(RETRY_MS);
      const record = deps.store.bot(bot)!;
      const list = await deps.staysBehind(record, deviceId, into !== undefined);
      if (notYetTold(list, approved.list).length) return askAgain(record, device, list);
      begin(bot, device, into);
      await run(bot, approved.list);
      if (outcomes.get(bot)?.state === "failed") stopFor(Infinity);
    });
  };

  const routes: RouteHandler = async ({ req, res, url, path, method, json, readBody }) => {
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
      if (!device.online) return { status: 409, error: `${whyNotOnline(device)} A bot moves only to a device dusk can reach.` };
      if (record.defaultBot) return { status: 409, error: `${record.name} is this device's own bot, so it stays here.` };
      const under = journal.get(bot);
      const moving = under && under.phase !== "abandon" ? `${record.name} is moving to ${under.name}.` : botMoveRefusal(record);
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
  return { routes, moveDuskTo };
}
