import { z } from "zod";

import { isoSecond } from "../../../packages/shared/device-link.ts";
import type { StoppedBy } from "../../../packages/shared/bot-work.ts";
import type { DeviceLink } from "../device-link/link.ts";
import type { OpenedLines } from "../host/opened-lines.ts";
import { OUTSIDE_STAYS_HERE } from "../host/outside-lineage.ts";
import type { PassedOnMessage } from "../../../packages/shared/wire.ts";
import { DeviceLinkError, linkRoute } from "../device-link/route.ts";
import { newSinceLastHandOver, passedOnFrom, passedOnLead, passedOnSchema, passOnToFollowUp, type PersonWords } from "../passed-on.ts";
import { workOriginSchema, type WorkOrigin } from "../peer-provenance.ts";
import { personOnly } from "../runtime/questions.ts";
import type { BotRecord, Message, Store } from "../store.ts";

const PAGE_CHARS = 16_000;
const STOP_SETTLE_MS = 5_000;

type Parent = { botId: string; threadId: string };
type Asker = { botId: string; deviceId?: string };
type Ancestor = Parent & { deviceId?: string };

export interface WorkerFamilies {
  started: ReadonlyArray<{ threadId: string; deviceId: string; title: string; parent: Parent }>;
  hosted: ReadonlyArray<{ threadId: string; parentDeviceId: string; parent: Parent }>;
}

export const workerThread = linkRoute("worker-thread",
  z.object({
    botId: z.string().min(1),
    threadId: z.string().min(1),
    from: z.object({ botId: z.string().min(1), name: z.string(), threadId: z.string().min(1), label: z.string(), device: z.string() }),
    action: z.enum(["message", "read", "stop", "find"]),
    text: z.string().trim().min(1).max(100_000).optional(),
    since: z.string().min(1).optional(),
    offset: z.number().int().min(0).optional(),
    origin: workOriginSchema.optional(),
    passedOn: passedOnSchema.optional(),
    tree: z.boolean().optional(),
    outside: z.boolean().optional(),
  }),
  z.object({ text: z.string(), label: z.string(), device: z.string(), deviceId: z.string(), stopped: z.boolean().optional(),
    nested: z.object({ stopped: z.array(z.string()), failed: z.array(z.string()) }).optional() }));

type Request = z.output<typeof workerThread.input>;
type Done = z.output<typeof workerThread.output>;
export type Sweep = { stopped: string[]; finished: string[]; failed: string[]; told: string[] };

export interface WorkerThreadsDeps {
  link: DeviceLink;
  store: Pick<Store, "botByThread" | "taskByThread" | "activePath" | "appendMessage">;
  families: WorkerFamilies;
  whyNotAgainHere(threadId: string): string | null;
  state(botId: string, threadId: string): "running" | "queued" | "waiting-on-you" | "idle";
  answerableQuestion(threadId: string): { requestId: string; question: string } | undefined;
  answer(botId: string, threadId: string, requestId: string, text: string, by: { name: string }, passedOn: PassedOnMessage[]): Promise<boolean>;
  steer(threadId: string, prompt: string, unread: () => void): Promise<boolean>;
  queue(botId: string, threadId: string, text: string, options: { peerAsk: { botId: string; name: string }; origin?: WorkOrigin; passedOn: Message["passedOn"]; prompt: string; rowId?: string }): void;
  stop(botId: string, threadId: string): Promise<void>;
  messaged(threadId: string): void;
  stopped(threadId: string): void;
  lines: Pick<OpenedLines, "set">;
  stopJobs(botId: string, threadIds: readonly string[]): { stopped: string[]; failed: string[] };
  stopOwed(threadId: string, by: StoppedBy | undefined): void;
  outside(threadId: string): boolean;
}

const notYours = (threadId: string) =>
  `Thread ${threadId} is not one of yours: message_thread, read_thread and stop_thread reach only the threads you started with start_thread and the threads those started.`;

export const notYoursToMessage = (threadId: string) =>
  `Thread ${threadId} is not one of yours: message_thread reaches only the threads you started with start_thread and the threads those started, and from a thread started on another device, the thread that started it and its siblings.`;

const changesNothing = ({ action }: Pick<Request, "action">) => action === "read" || action === "find";

const STATE_WORDS = { running: "running", queued: "queued", "waiting-on-you": "waiting on the person", idle: "not running" } as const;

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

function rowLine(row: Message): string | null {
  const said = row.text?.trim() ?? "", tag = `[${row.id} · ${isoSecond(row.at)}]`;
  if (row.kind === "text" && row.role === "user") return `${tag} ${row.peerAsk ? `@${row.peerAsk.name}` : "person"}: ${said}`;
  if (row.kind === "text") return `${tag} reply: ${said}`;
  if (row.kind === "activity" && row.tool) {
    const output = row.tool.output?.trim();
    return `${tag} step: ${row.tool.name}${row.tool.ok === false ? " (failed)" : ""}${output ? `\n${output}` : ""}`;
  }
  if (row.card) {
    const asked = [row.card.title, row.card.subtitle].filter(Boolean).join(": ");
    const outcome = row.card.answeredText !== undefined ? `answered: ${row.card.answeredText}` : row.card.answered ? String(row.card.answered) : "waiting";
    return `${tag} card: ${asked} (${outcome})`;
  }
  return null;
}

export function createWorkerThreads(deps: WorkerThreadsDeps) {
  const { link, store, families } = deps;

  const owned = (threadId: string) => {
    const bot = store.botByThread(threadId);
    const task = bot ? store.taskByThread(bot.id, threadId) : undefined;
    return bot && task ? { bot, task } : undefined;
  };

  function parentOf(threadId: string): Ancestor | undefined {
    const record = families.hosted.find((one) => one.threadId === threadId);
    if (record) return { deviceId: record.parentDeviceId, botId: record.parent.botId, threadId: record.parent.threadId };
    const thread = owned(threadId);
    const opener = thread?.task.openedBy;
    return opener?.threadId && opener.botId === thread!.bot.id ? { botId: opener.botId, threadId: opener.threadId } : undefined;
  }

  const startedHere = (ancestor: Ancestor): Ancestor | undefined => {
    const record = families.started.find((one) => one.threadId === ancestor.threadId && one.deviceId === ancestor.deviceId);
    return record && { botId: record.parent.botId, threadId: record.parent.threadId };
  };

  function inTree(threadId: string, asker: Asker): boolean {
    const seen = new Set<string>();
    for (let up = parentOf(threadId); up && !seen.has(`${up.deviceId ?? ""}:${up.threadId}`); ) {
      seen.add(`${up.deviceId ?? ""}:${up.threadId}`);
      if (up.botId === asker.botId && up.deviceId === asker.deviceId) return true;
      up = up.deviceId ? startedHere(up) : parentOf(up.threadId);
    }
    return false;
  }

  const startedUnder = (asker: Asker) => families.started.filter((record) => (asker.deviceId ? inTree(record.parent.threadId, asker) : record.parent.botId === asker.botId));

  async function onDevice(deviceId: string, input: Request): Promise<Done | null> {
    try {
      return await link.call(deviceId, workerThread, input);
    } catch (error) {
      if (error instanceof DeviceLinkError && error.status === 404) return null;
      throw error;
    }
  }

  async function elsewhere(input: Request, asker: Asker, by: StoppedBy): Promise<Done | null> {
    const under = startedUnder(asker);
    const exact = under.find((record) => record.threadId === input.threadId);
    if (exact) {
      if (input.action === "stop" && !input.outside) deps.stopOwed(exact.threadId, by);
      const done = await onDevice(exact.deviceId, { ...input, botId: exact.parent.botId });
      if (!changesNothing(input)) deps.stopOwed(exact.threadId, undefined);
      if (done?.stopped) deps.stopped(exact.threadId);
      return done;
    }
    const online = new Set(link.devices().filter((device) => device.online && !device.self).map((device) => device.id));
    for (const record of under) {
      if (!online.has(record.deviceId)) continue;
      online.delete(record.deviceId);
      const found = await onDevice(record.deviceId, { ...input, botId: record.parent.botId });
      if (found) return found;
    }
    return null;
  }

  async function here(input: Request): Promise<Done> {
    const { bot, task } = owned(input.threadId)!;
    const label = `#${task.title}`;
    const where = `${label} on ${link.name}`;
    const done = (text: string): Done => ({ text, label, device: link.name, deviceId: link.id });
    if (input.action === "find") return done(where);
    if (input.action === "read") return done(read(bot, input.threadId, where, input.since, input.offset));
    if (input.action === "stop") {
      const swept = input.tree ? await stopUnder(bot, input.threadId, { ownJobs: true, outside: input.outside }) : undefined;
      const nested = swept && { nested: { stopped: swept.stopped, failed: swept.failed } };
      if (deps.state(bot.id, input.threadId) === "idle") return { ...done(`${where} is not running: there is nothing to stop.`), stopped: false, ...nested };
      for (let attempt = 0; attempt < 2 && deps.state(bot.id, input.threadId) !== "idle"; attempt += 1) {
        await deps.stop(bot.id, input.threadId);
        for (let waited = 0; waited < STOP_SETTLE_MS && deps.state(bot.id, input.threadId) !== "idle"; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      deps.stopped(input.threadId);
      if (deps.state(bot.id, input.threadId) !== "idle") throw new DeviceLinkError(502, `${where} was told to stop twice and still shows ${STATE_WORDS[deps.state(bot.id, input.threadId)]}.`);
      return { ...done(`Stopped the running turn of ${where}. The thread stays: message_thread starts it again.`), stopped: true, ...nested };
    }
    const sent = await message(bot, input, where);
    deps.messaged(input.threadId);
    return done(sent);
  }

  function read(bot: BotRecord, threadId: string, where: string, since?: string, offset = 0): string {
    const rows = store.activePath(threadId);
    const start = since === undefined ? 0 : rows.findIndex((row) => row.id === since) + 1;
    if (start === 0 && since !== undefined) throw new DeviceLinkError(400, `${where} has no message ${since}: pass an id read_thread showed.`);
    const shown = rows.slice(start).flatMap((row) => rowLine(row) ?? []);
    const header = `${where} [thread id: ${threadId}], ${STATE_WORDS[deps.state(bot.id, threadId)]}.`;
    const last = rows.at(-1)?.id;
    const later = last ? `Pass since "${last}" to read only what comes after this.` : "";
    const whole = shown.join("\n");
    if (!whole) return [header, since === undefined ? "Nothing yet." : "Nothing new.", later].filter(Boolean).join("\n");
    const page = whole.slice(offset, offset + PAGE_CHARS);
    const end = offset + page.length;
    const more = end < whole.length
      ? `Characters ${offset}-${end} of ${whole.length}. Next page: read_thread with ${since === undefined ? "" : `since "${since}" and `}offset ${end}.`
      : later;
    return [header, page, more].join("\n");
  }

  async function message(bot: BotRecord, input: Request, where: string): Promise<string> {
    const { from } = input;
    const text = input.text!;
    const state = deps.state(bot.id, input.threadId), refused = state === "idle" ? deps.whyNotAgainHere(input.threadId) : null;
    if (refused) throw new DeviceLinkError(409, `${where} is not running, and this would start it again. ${refused}`);
    const passedOn = newSinceLastHandOver(store.activePath(input.threadId), passedOnFrom(input.origin, input.passedOn));
    const asked = deps.answerableQuestion(input.threadId);
    if (asked && !personOnly(asked.question)) {
      if (await deps.answer(bot.id, input.threadId, asked.requestId, text, from, passedOn)) return `Answered the question ${where} waited on ("${clip(asked.question, 200)}"). It carries on with your answer.`;
    }
    const direct = parentOf(input.threadId)?.threadId === from.threadId;
    const line = `From ${direct ? "your parent thread" : "thread"} ${from.label} on ${from.device} [thread id: ${from.threadId}]:\n\n${text}`;
    const prompt = `${line}\n\n(This comes from a thread above yours in the same work, not the person's words. Your result reaches it when your turn ends.)`;
    const peerAsk = { botId: from.botId, name: from.name };
    const waits = state === "waiting-on-you" ? " It waits on the person to answer a card there first." : "";
    const queue = (rowId?: string) => deps.queue(bot.id, input.threadId, line, { peerAsk, passedOn, ...(input.origin ? { origin: input.origin } : {}), prompt, rowId });
    let row: Message | undefined;
    if (state === "running" && await deps.steer(input.threadId, `${passedOnLead(passedOn, prompt)}${prompt}`, () => queue(row?.id))) {
      row = store.appendMessage(input.threadId, { role: "user", kind: "text", text: line, peerAsk, passedOn, steered: true });
      return `Sent to ${where}. It is running, so it reads this at its next step.`;
    }
    queue();
    if (state === "idle") return `Sent to ${where}. It was not running, so this starts a new turn there.`;
    return `Sent to ${where}. It reads this when its current turn ends.${waits}`;
  }

  const openerOf = (threadId: string) => parentOf(threadId)?.threadId ?? families.started.find((record) => record.threadId === threadId)?.parent.threadId;

  async function route(input: Request, asker: Asker, by: StoppedBy = { kind: "bot", botId: input.from.botId, name: input.from.name }): Promise<Done> {
    const done = await reach(input, asker, by);
    const opener = openerOf(input.threadId);
    if (opener && done.stopped) deps.lines.set(opener, input.threadId, { state: "stopped", stoppedBy: by });
    if (opener && input.action === "message") deps.lines.set(opener, input.threadId, { state: "running" });
    return done;
  }

  async function reach(input: Request, asker: Asker, by: StoppedBy): Promise<Done> {
    const local = owned(input.threadId);
    if (local) {
      const openedByAsker = changesNothing(input) && asker.deviceId !== undefined && local.task.openedBy?.botId === asker.botId;
      if (!openedByAsker && !inTree(input.threadId, asker)) throw new DeviceLinkError(403, notYours(input.threadId));
      if (input.outside && !changesNothing(input) && !local.task.outside) throw new DeviceLinkError(403, OUTSIDE_STAYS_HERE);
      if (input.action === "message" && families.started.some(({ threadId }) => threadId === input.threadId)) throw new DeviceLinkError(409, "That thread is moving to another device right now. Send the message again in a moment.");
      return here(input);
    }
    const found = await elsewhere(input, asker, by);
    if (!found) throw new DeviceLinkError(404, notYours(input.threadId));
    return found;
  }

  link.handle(workerThread, (input, caller) => route(input, { botId: input.botId, deviceId: caller.id }));

  async function act(from: BotRecord, fromThreadId: string, label: string, origin: WorkOrigin, personWords: PersonWords, body: Record<string, unknown>): Promise<{ status: number; body: Done | { error: string } }> {
    const threadId = typeof body.thread_id === "string" ? body.thread_id.trim() : "";
    const action = body.action;
    const text = typeof body.message === "string" ? body.message.trim() : "";
    if (!threadId || (action !== "message" && action !== "read" && action !== "stop") || (action === "message" && !text)) {
      return { status: 400, body: { error: "thread_id is required, and message too for message_thread" } };
    }
    if (threadId === fromThreadId) return { status: 400, body: { error: "That is the conversation you are in." } };
    const input: Request = {
      botId: from.id, threadId, action, ...(action === "message" ? { text, passedOn: personWords(passOnToFollowUp), origin: origin.kind === "user" ? { kind: "user", request: origin.request } : origin } : {}),
      ...(typeof body.since === "string" && body.since.trim() ? { since: body.since.trim() } : {}),
      ...(Number.isSafeInteger(body.offset) && (body.offset as number) > 0 ? { offset: body.offset as number } : {}),
      from: { botId: from.id, name: from.name, threadId: fromThreadId, label, device: link.name }, outside: deps.outside(fromThreadId),
    };
    try {
      return { status: 200, body: await route(input, { botId: from.id }) };
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      return { status: error.status === 403 || error.status === 404 ? 403 : error.status === 400 ? 400 : 502, body: { error: error.message } };
    }
  }

  async function deviceOf(from: BotRecord, fromThreadId: string, threadId: string): Promise<string | undefined> {
    const started = startedUnder({ botId: from.id }).find((record) => record.threadId === threadId);
    if (started) return started.deviceId;
    const input: Request = { botId: from.id, threadId, action: "find", from: { botId: from.id, name: from.name, threadId: fromThreadId, label: "", device: link.name } };
    try {
      return (await reach(input, { botId: from.id }, { kind: "bot", botId: from.id, name: from.name })).deviceId;
    } catch (error) {
      if (error instanceof DeviceLinkError && (error.status === 403 || error.status === 404)) return undefined;
      throw error;
    }
  }

  function threadsHereUnder(from: BotRecord, fromThreadId: string) {
    const under = (threadId: string): boolean => {
      const seen = new Set<string>();
      for (let up = parentOf(threadId); up && up.deviceId === undefined && up.botId === from.id && !seen.has(up.threadId); up = parentOf(up.threadId)) {
        if (up.threadId === fromThreadId) return true;
        seen.add(up.threadId);
      }
      return false;
    };
    return (from.tasks ?? []).filter((task) => under(task.threadId));
  }

  async function stopUnder(from: BotRecord, fromThreadId: string, { ownJobs = false, outside = false } = {}): Promise<Sweep> {
    const local = threadsHereUnder(from, fromThreadId);
    const threads = [
      ...local,
      ...families.started.filter((record) => record.parent.botId === from.id && (record.parent.threadId === fromThreadId || local.some((task) => task.threadId === record.parent.threadId))),
    ];
    const jobs = deps.stopJobs(from.id, [...(ownJobs ? [fromThreadId] : []), ...local.filter((task) => !outside || task.outside).map((task) => task.threadId)]);
    const sweep: Sweep = { stopped: jobs.stopped.map((label) => `background job ${label}`), finished: [], failed: jobs.failed.map((label) => `background job ${label}`), told: [] };
    await Promise.all(threads.map(async ({ threadId, title }) => {
      try {
        const done = await route({ botId: from.id, threadId, action: "stop", from: { botId: from.id, name: from.name, threadId: fromThreadId, label: "", device: link.name }, outside,
          ...(owned(threadId) ? {} : { tree: true }) }, { botId: from.id });
        if (done.stopped === undefined) sweep.told.push(done.text);
        else (done.stopped ? sweep.stopped : sweep.finished).push(`${done.label} on ${done.device}`);
        sweep.stopped.push(...done.nested?.stopped ?? []);
        sweep.failed.push(...done.nested?.failed ?? []);
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        sweep.failed.push(`#${title}: ${error.message}`);
      }
    }));
    return sweep;
  }

  async function stopAll(from: BotRecord, fromThreadId: string, stopJobs: (threadIds: string[]) => Promise<Pick<Sweep, "stopped" | "finished" | "failed">>): Promise<string> {
    const outside = deps.outside(fromThreadId);
    const givingJobs = [fromThreadId, ...threadsHereUnder(from, fromThreadId).filter((task) => !outside || task.outside).map((task) => task.threadId)];
    const [jobs, threads] = await Promise.all([stopJobs(givingJobs), stopUnder(from, fromThreadId, { outside })]);
    const { told } = threads, both = (end: keyof typeof jobs) => [...jobs[end], ...threads[end]];
    const stopped = both("stopped"), finished = both("finished"), failed = both("failed");
    const lines = [
      ...(stopped.length ? [`Stopped: ${stopped.join("; ")}.`] : []),
      ...(finished.length ? [`Already finished: ${finished.join("; ")}.`] : []),
      ...(failed.length ? [`Couldn't confirm stopped: ${failed.join("; ")}. Tell the person these may still be running.`] : []),
      ...told,
    ];
    return lines.length ? lines.join("\n") : "Nothing this chat started was running: no threads and no jobs for other bots.";
  }

  async function stopThreads(from: Pick<BotRecord, "id" | "name">, threadIds: readonly string[], by?: StoppedBy): Promise<void> {
    await Promise.all(threadIds.map(async (threadId) => {
      const top = openerOf(threadId);
      if (!top) return;
      try {
        await route({ botId: from.id, threadId, action: "stop", tree: true, from: { botId: from.id, name: from.name, threadId: top, label: "", device: link.name } }, { botId: from.id }, by);
      } catch (error) {
        if (!(error instanceof DeviceLinkError)) throw error;
        console.error(`worker-threads: could not stop ${threadId}: ${error.message}`);
      }
    }));
  }

  function threadUnder(topThreadId: string, threadId: string): { threadId: string; title: string } | undefined {
    const seen = new Set<string>();
    for (let at = threadId; !seen.has(at); ) {
      seen.add(at);
      const started = families.started.find((record) => record.threadId === at);
      const up = started?.parent.threadId ?? parentOf(at)?.threadId;
      if (up === undefined) return undefined;
      if (up === topThreadId) return { threadId: at, title: started?.title ?? owned(at)!.task.title };
      at = up;
    }
    return undefined;
  }

  return { act, deviceOf, stopAll, stopThreads, threadUnder };
}
