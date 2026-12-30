import { rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { DEVICE_THREAD_CARD } from "../../../packages/shared/ask-first.ts";
import { isStoppedTurnName, PERSON_STOPPED_TURN_NAME } from "../../../packages/shared/client-cancel.ts";
import { failedTurnCause } from "../../../packages/shared/failed-turn.ts";
import { refusalOf, type AskFirstOutcome, type AskFirstRequest } from "../ask-first.ts";
import { readSavedStateOrEmpty, writeFileAtomicIfChanged } from "../atomic.ts";
import { soulHash } from "../bot-folder.ts";
import { rotationColor } from "../bot-look.ts";
import { botMoveRefusal } from "../bot-moves.ts";
import { livesOn } from "../device-move/moved-out.ts";
import { newId } from "../contracts.ts";
import { onlineDevice, whyNotOnline, type DeviceLink } from "../device-link/link.ts";
import { DeviceLinkError } from "../device-link/route.ts";
import type { DefaultSelectionContext } from "../default-model-selection.ts";
import { signInWarning, threadEngine, type DeviceEngine } from "../device-engines.ts";
import { passOn, type PersonWords } from "../passed-on.ts";
import { filesIn, withNote, RECEIVER_FETCHES_FILES_TIMEOUT_MS, type JobFiles } from "../host/job-files.ts";
import { openedFrom } from "../host/opened-from.ts";
import type { ThreadStart } from "../host/thread-start.ts";
import { worksWithout, type ProjectPlace } from "../host/project-place.ts";
import { takePlace } from "../carried-work/work-place.ts";
import type { ThreadWorktrees } from "../host/thread-worktrees.ts";
import { type ProjectsElsewhere, type ProjectThere } from "../carried-work/projects-elsewhere.ts";
import { broughtHereSchema, jobFilesSchema, stoppedBySchema } from "../runtime/store.ts";
import { workOrigin, workOriginSchema, type WorkOrigin } from "../peer-provenance.ts";
import { ownerOrAdmin, pressedByPerson } from "../request-auth.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import { hasQueuedSteeredMessages, queuedThreadPosition } from "../steer-queue.ts";
import { savedTask, threadTitleFrom, type BotRecord, type Message, type Store, type TaskRecord } from "../store.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { WorkBroughtHere } from "../runtime/types.ts";
import { threadMovedTo, type MovedThread } from "../thread-moves/link-routes.ts";
import { limitRemoteThreads, livesOnThisDevice, remoteParent, remoteThreadState, remoteThreadStates, registerRemoteThread, reportRemoteThread, startRemoteThread, type RemoteThreadState } from "./link-routes.ts";
import { appsOf, botApps, botLimits, createPersonas, hostedBot, readOnlyApprovals, readOnlyOf, remoteScope, UNKNOWN_LIMITS, type BotLimits, type HostedBot, type PersonasDeps } from "./persona.ts";
import { createThreadMessages } from "./thread-messages.ts";
import { createWorkerThreads, notYoursToMessage, type Sweep, type WorkerThreadsDeps } from "./worker-threads.ts";
import type { OpenedLines } from "../host/opened-lines.ts";
import { type ResultWakes, THREAD_RESULT_NOTE } from "../host/result-wakes.ts";
import type { Coordinator } from "../coordinator.ts";

const REDELIVER_MS = 10_000;
const STATES_TIMEOUT_MS = 3_000;
const EQUIP_TIMEOUT_MS = 60_000;

const startedSchema = z.object({
  threadId: z.string(),
  deviceId: z.string(),
  title: z.string(),
  parent: remoteParent,
  origin: workOriginSchema,
  project: z.string().optional(),
  startedAt: z.number(),
  state: remoteThreadState,
  heardAt: z.number().optional(),
  handedBack: z.string().optional(),
  stopOwed: stoppedBySchema.optional(),
  toldReadOnly: z.boolean().optional(),
});

const taskSchema = z.custom<TaskRecord>((value) => typeof value === "object" && value !== null && typeof (value as TaskRecord).threadId === "string");

const hostedSchema = z.object({
  threadId: z.string(),
  bot: hostedBot.optional(),
  botName: z.string().default(""),
  title: z.string(),
  parentDeviceId: z.string(),
  plain: z.boolean().optional(),
  toolScope: remoteScope.optional(),
  apps: botApps.optional(),
  approvals: readOnlyApprovals.optional(),
  parent: remoteParent,
  answersNobody: z.boolean().optional(),
  depth: z.number().int().min(1).default(1),
  startedAt: z.number(),
  place: broughtHereSchema.optional(),
  reported: z.object({ messageId: z.string(), ok: z.boolean(), result: z.string(), stopped: z.boolean().optional(), files: jobFilesSchema.optional(), delivered: z.boolean() }).optional(),
  task: taskSchema.optional(),
});

const keptSchema = z.object({ threadId: z.string(), bot: hostedBot, limits: botLimits.optional(), task: taskSchema.optional() });

const savedSchema = z.object({ started: z.array(startedSchema).default([]), hosted: z.array(hostedSchema).default([]), kept: z.array(keptSchema).default([]), wentAheadOnNever: z.array(z.string()).default([]) });

type Saved = z.infer<typeof savedSchema>;
type HostedRemoteThread = Omit<Saved["hosted"][number], "bot" | "task"> & { bot: HostedBot };
type KeptThread = Omit<Saved["kept"][number], "task">;

interface RemoteThreadRow {
  threadId: string;
  title: string;
  device: string;
  state: RemoteThreadState;
  startedAt: number;
  lastActivityAt?: number;
  knownAt?: number;
  offline?: string;
}

type Opened = { state: "running" } | { state: "queued"; position?: number } | { state: "failed"; error: string };

export interface RemoteThreadsDeps {
  dataDir: string;
  link: DeviceLink;
  store: Pick<Store, "bots" | "bot" | "ownBot" | "createTask" | "deleteTask" | "hostThreads" | "patchBot" | "deleteBot" | "botByThread" | "patchTask" | "taskByThread" | "activePath" | "appendMessage" | "onChange" | "tasks" | "placeThread">;
  movedOut: PersonasDeps["movedOut"];
  ownerNow: PersonasDeps["ownerNow"];
  skills: PersonasDeps["skills"];
  mcp: PersonasDeps["mcp"];
  threadStart: ThreadStart;
  placeElsewhere: ProjectPlace["elsewhere"];
  projectsElsewhere(): Pick<ProjectsElsewhere, "put" | "bringBack">;
  openWorktree: ThreadWorktrees["open"];
  staysHere(mcpServer: string): boolean;
  enterComputer(botId: string, threadId: string, deviceId: string): Promise<string | null>;
  mayEnterUnasked(botId: string, threadId: string, deviceId: string): Promise<boolean>;
  neverHere(): string | null;
  desktopManaged: boolean;
  returned(threadId: string): void;
  indexedTitle(threadId: string): string | undefined;
  openThread(botId: string, threadId: string, text: string, origin: WorkOrigin, asker: { botId: string; name: string }, passedOn: Message["passedOn"]): Promise<Opened>;
  outside(threadId: string): boolean;
  worksInBotChat(threadId: string): boolean;
  checkModel(raw: unknown): { ok: true; selection: { instanceId: string; model: string } } | { ok: false; error: string };
  threadDepth(threadId: string): number;
  engines(): Promise<DeviceEngine[]>;
  engineContext: DefaultSelectionContext;
  threadBusy(botId: string, threadId: string): boolean;
  workUnder(botId: string, threadId: string): boolean;
  awaitingAnswer(threadId: string): boolean;
  drainQueue(): void;
  workers: Pick<WorkerThreadsDeps, "state" | "answerableQuestion" | "answer" | "steer" | "queue" | "stop" | "messaged" | "stopped" | "stopJobs"> & { lines: OpenedLines };
  files: Pick<JobFiles, "bring">;
  results: Pick<ResultWakes, "deliver">;
  jobs: Pick<Coordinator, "waitForHelper" | "helperNotStarted" | "helperResult">;
  settleLocal(): void;
}

const load = (file: string): Saved => readSavedStateOrEmpty(file, savedSchema, savedSchema.parse({}));

const REPORT_CAP = 16_000;

export const clippedReport = (result: string) => result.length <= REPORT_CAP ? result
  : `${result.slice(0, REPORT_CAP)}\n\n[Cut at ${REPORT_CAP.toLocaleString("en")} characters: read the whole report with read_thread.]`;

export const STOPPED_BEFORE_ANSWER = { ok: false, result: "It was stopped in that thread before it answered." };
const stopped = (message: Message) => message.kind === "activity" && isStoppedTurnName(message.tool?.name ?? "");
export const endedWithoutReply = (rows: readonly Message[]): { ok: boolean; result: string; hostError?: true } =>
  rows.some(stopped) ? STOPPED_BEFORE_ANSWER : { ok: false, result: "The thread ended without a reply.", hostError: true };

export const endedWithoutResult = (title: string, threadId: string, why: string) => `#${title} ended without a result [thread id: ${threadId}]: ${why}.`;
export const STOPPED_BY_PERSON = "the person stopped it";
export const stoppedByPerson = (path: readonly Message[]): boolean => path.slice(path.findLastIndex((row) => row.role === "user") + 1)
  .some((row) => row.kind === "activity" && row.tool?.name === PERSON_STOPPED_TURN_NAME);

export function lastOutcome(path: readonly Message[], deliveredThrough?: string): { messageId: string; ok: boolean; result: string; hostError?: boolean } | null {
  const sent = path.findLastIndex((message) => message.role === "user" && (!message.steered || message.requestPending !== undefined));
  const delivered = deliveredThrough === undefined ? -1 : path.findIndex((message) => message.id === deliveredThrough);
  const after = sent < 0 ? [] : path.slice(Math.max(sent, delivered) + 1);
  const last = after.at(-1);
  if (!last || after.some((message) => message.kind === "activity" && message.tool?.name === PERSON_STOPPED_TURN_NAME)) return null;
  const said = (message: Message) => message.role === "bot" && message.kind === "text" && !message.sideReply && !message.autoSummary && Boolean(message.text?.trim());
  const finished = after.filter((message) => said(message) && message.turnTerminal);
  const replies = finished.length ? finished : after.filter(said).slice(-1);
  const report = replies.at(-1);
  const reportAt = report ? after.lastIndexOf(report) : -1;
  const failure = after.findLast((message, index) => index > reportAt && message.kind === "activity" && message.tool?.ok === false && failedTurnCause(message.tool.name) !== null)?.tool?.name;
  const text = replies.map((reply) => reply.text!.trim()).join("\n\n");
  if (report && !failure && report.turnSucceeded !== false) return { messageId: last.id, ok: true, result: text };
  if (report) return { messageId: last.id, ok: false, result: `${failure ?? "The turn failed"} after this reply:\n\n${text}` };
  if (delivered > sent) return null;
  return { messageId: last.id, ...(failure ? { ok: false, result: failure } : endedWithoutReply(after)) };
}

const isHolder = (bot: BotRecord) => (bot as { hostsThreads?: unknown }).hostsThreads === true;

export function createRemoteThreads(deps: RemoteThreadsDeps) {
  const { link, store } = deps;
  const file = join(deps.dataDir, "remote-threads.json");
  const loaded = load(file);
  const holder = store.bots.find(isHolder);
  const asBots = new Map<string, BotRecord>();

  function hostedBotRecord(bot: HostedBot, name: string, task: TaskRecord): BotRecord {
    const known = asBots.get(bot.botId);
    if (known) {
      known.tasks = [task, ...(known.tasks ?? []).filter((one) => one.threadId !== task.threadId)];
      return known;
    }
    const made: BotRecord = {
      id: bot.botId, threadId: task.threadId, name, title: "", description: "", soul: "", soulHash: soulHash(""), notifications: true, color: rotationColor(0),
      unread: false, modelSelection: structuredClone(task.modelSelection!), resumeCursors: {}, createdAt: task.createdAt, cloudBackend: "vps", tasks: [task],
    };
    asBots.set(bot.botId, made);
    return made;
  }

  const legacyTask = (threadId: string, task: TaskRecord | undefined): TaskRecord | undefined => {
    const found = task ?? holder?.tasks?.find((one) => one.threadId === threadId);
    return found && { ...found, modelSelection: found.modelSelection ?? holder?.modelSelection };
  };
  const saved: { started: Saved["started"]; hosted: HostedRemoteThread[]; kept: KeptThread[] } = { started: loaded.started, hosted: [], kept: [] };
  for (const { task, ...row } of loaded.hosted) {
    const bot = row.bot ?? { ownerDeviceId: row.parentDeviceId, botId: row.parent.botId };
    const kept = legacyTask(row.threadId, task);
    const record: HostedRemoteThread = { ...row, bot, ...(row.bot ? {} : { plain: true }), botName: row.botName || row.parent.botName };
    saved.hosted.push(record);
    if (kept) hostedBotRecord(bot, record.botName, kept);
  }
  for (const { task, ...row } of loaded.kept) {
    saved.kept.push(row);
    const kept = legacyTask(row.threadId, task);
    if (kept) hostedBotRecord(row.bot, "", kept);
  }

  const wentAhead = new Set(loaded.wentAheadOnNever);
  const taskOf = (botId: string, threadId: string) => asBots.get(botId)?.tasks?.find((task) => task.threadId === threadId);
  const save = () => {
    const withTask = <T extends { threadId: string; bot: HostedBot }>(row: T) => {
      const task = taskOf(row.bot.botId, row.threadId);
      return task ? { ...row, task: savedTask({ ...task, modelSelection: task.modelSelection ?? asBots.get(row.bot.botId)!.modelSelection }) } : row;
    };
    writeFileAtomicIfChanged(file, `${JSON.stringify({ started: saved.started, hosted: saved.hosted.map(withTask), kept: saved.kept.map(withTask), wentAheadOnNever: [...wentAhead] }, null, 2)}\n`);
  };
  const hosted = new Map(saved.hosted.filter((record) => !store.ownBot(record.bot.botId)).map((record) => [record.threadId, record]));
  const hostedFor = (threadId: string) => hosted.get(threadId)?.bot ?? saved.kept.find((record) => record.threadId === threadId)?.bot;
  const hostedAbove = (threadId: string) => hosted.get(threadId) ?? [...openedFrom(store, threadId)].map((task) => hosted.get(task.threadId)).find(Boolean);

  const isAtHomeOn = (threadId: string, deviceId: string): boolean => {
    const threadRunsHere = deviceId === link.id, botLivesThere = deviceId === hostedFor(threadId)?.ownerDeviceId;
    return threadRunsHere || botLivesThere;
  };
  const whyNotOn = async (botId: string, threadId: string, deviceId: string): Promise<string | null> =>
    isAtHomeOn(threadId, deviceId) ? null : deps.enterComputer(botId, threadId, deviceId);
  const mayReadOn = async (botId: string, threadId: string, deviceId: string): Promise<boolean> =>
    isAtHomeOn(threadId, deviceId) || deps.mayEnterUnasked(botId, threadId, deviceId);
  const livesHere = (asked: { bot: string } | { thread: string }): boolean => {
    if ("bot" in asked) return Boolean(store.ownBot(asked.bot));
    const owner = hostedFor(asked.thread) ? null : store.botByThread(asked.thread);
    return Boolean(owner && store.ownBot(owner.id));
  };
  link.handle(livesOnThisDevice, async (asked) => ({ lives: livesHere(asked) }));
  const worksForABotOn = async (deviceId: string, asked: { bot: string } | { thread: string }): Promise<boolean> => {
    if (deviceId === link.id) return livesHere(asked);
    try { return (await link.call(deviceId, livesOnThisDevice, asked)).lives; } catch (error) {
      if (error instanceof DeviceLinkError) return false;
      throw error;
    }
  };
  function personWentAhead(threadId: string): void {
    if (wentAhead.has(threadId)) return;
    wentAhead.add(threadId);
    save();
  }
  function forgetWhoWentAhead(): void {
    if (!wentAhead.size) return;
    wentAhead.clear();
    save();
  }
  const whyNotAgainHere = (threadId: string) => (hostedFor(threadId) ? deps.neverHere() : null);

  store.hostThreads({
    bot: (id) => asBots.get(id),
    botByThread: (threadId) => {
      const bot = hostedFor(threadId);
      return bot && taskOf(bot.botId, threadId) ? asBots.get(bot.botId) : undefined;
    },
    limitsOf,
    save,
  });
  save();
  if (holder) {
    store.patchBot(holder.id, { tasks: [], threadId: newId() });
    store.deleteBot(holder.id);
  }

  const deviceName = (id: string) => link.devices().find((device) => device.id === id)?.name ?? id;
  const keptHere = (threadId: string) => saved.kept.find((record) => record.threadId === threadId && !store.ownBot(record.bot.botId));
  const personas = createPersonas(deps, (threadId) => {
    const record = hostedAbove(threadId), kept = record ? undefined : keptHere(threadId);
    if (record) return { ...record, learn: (limits) => { Object.assign(record, limits); save(); } };
    return kept && { bot: kept.bot, kept: true, learn: (limits) => { kept.limits = { ...UNKNOWN_LIMITS, approvals: kept.limits?.approvals, ...limits }; save(); } };
  }, (threadId) => saved.started.find((record) => record.threadId === threadId)?.parent.threadId);
  rmSync(join(deps.dataDir, "remote-personas.json"), { force: true });
  const slotOwner = (threadId?: string) => threadId ? hosted.get(threadId)?.parent.botId : undefined;
  function limitsOf(bot: BotRecord, threadId: string): BotLimits {
    if (store.ownBot(bot.id)) return { apps: appsOf(bot), toolScope: bot.toolScope, approvals: readOnlyOf(bot) };
    const record = hosted.get(threadId), openedIn = store.taskByThread(bot.id, threadId)?.openedBy?.threadId;
    if (record) return { apps: record.apps ?? UNKNOWN_LIMITS.apps, toolScope: record.toolScope, approvals: record.approvals };
    return keptHere(threadId)?.limits ?? (openedIn ? limitsOf(bot, openedIn) : UNKNOWN_LIMITS);
  }

  function liveState({ bot: { botId }, threadId }: HostedRemoteThread): "running" | "queued" | "waiting-on-you" | null {
    const task = store.taskByThread(botId, threadId);
    if (!task) return null;
    if (task.activity === "waiting-on-you" || deps.awaitingAnswer(threadId)) return "waiting-on-you";
    if (deps.threadBusy(botId, threadId)) return "running";
    if (queuedThreadPosition(botId, threadId) !== null || hasQueuedSteeredMessages(botId, threadId)) return "queued";
    return null;
  }

  function hostedState(record: HostedRemoteThread): RemoteThreadState {
    const live = liveState(record);
    if (live) return live;
    if (!record.reported) return store.taskByThread(record.bot.botId, record.threadId) ? "running" : "failed";
    return record.reported.ok ? "done" : "failed";
  }

  const sending = new WeakSet<NonNullable<HostedRemoteThread["reported"]>>();
  async function deliver(record: HostedRemoteThread): Promise<void> {
    const reported = record.reported;
    if (!reported || reported.delivered || sending.has(reported)) return;
    sending.add(reported);
    try {
      await link.call(record.parentDeviceId, reportRemoteThread, { threadId: record.threadId, parentThreadId: record.parent.threadId, messageId: reported.messageId, ok: reported.ok, result: reported.result, files: reported.files, ...(reported.stopped ? { stopped: true } : {}) },
        reported.files?.length || store.taskByThread(record.bot.botId, record.threadId)?.project ? { timeoutMs: RECEIVER_FETCHES_FILES_TIMEOUT_MS } : {});
    } catch (error) {
      if (!(error instanceof DeviceLinkError) || error.status >= 500) return;
      if (error.status === 409 && record.reported === reported && !reported.delivered) {
        const line = store.appendMessage(record.threadId, { role: "bot", kind: "activity", tool: { name: serverLine(conversationLanguage(record.threadId), "server.teammates.sendFailed", { detail: error.message }), ok: false } });
        reported.messageId = line.id;
      }
    } finally {
      sending.delete(reported);
    }
    if (record.reported !== reported) return;
    reported.delivered = true;
    save();
  }

  const unsettled = new Set(saved.hosted.map((record) => record.threadId));
  function settle(): void {
    let changed = false;
    for (const record of saved.hosted.filter((one) => !one.answersNobody)) {
      if (liveState(record)) unsettled.add(record.threadId);
      if (!unsettled.has(record.threadId) || liveState(record) || deps.workUnder(record.bot.botId, record.threadId)) continue;
      unsettled.delete(record.threadId);
      const path = store.activePath(record.threadId);
      const outcome = !store.taskByThread(record.bot.botId, record.threadId) ? { messageId: "deleted", ok: false, result: "The thread was deleted." }
        : stoppedByPerson(path) ? { messageId: path.at(-1)!.id, ok: false, result: "", stopped: true }
        : lastOutcome(path, record.reported?.messageId);
      if (!outcome || outcome.messageId === record.reported?.messageId) continue;
      const files = filesIn(path.slice(path.findIndex((row) => row.id === record.reported?.messageId) + 1));
      record.reported = { ...outcome, ...(files.length ? { files } : {}), delivered: false };
      changed = true;
      void deliver(record);
    }
    if (changed) save();
  }

  async function readToOpen(threadId: string) {
    const read = await personas.readToOpen(threadId);
    if (read) unsettled.add(threadId);
    return read;
  }

  function queueWaitsForRead(threadId: string): boolean {
    const waits = personas.queueWaitsForRead(threadId);
    if (waits) unsettled.add(threadId);
    return waits;
  }

  function reportOnItsWay(threadId: string): boolean {
    settle();
    return saved.hosted.some((record) => record.threadId === threadId && record.reported?.delivered === false);
  }

  function owesResult(threadId: string): boolean {
    return reportOnItsWay(threadId) || unsettled.has(threadId);
  }

  let settling = false;
  function settleSoon(): void {
    if (settling || !saved.hosted.length) return;
    settling = true;
    setImmediate(() => {
      settling = false;
      settle();
    });
  }
  store.onChange(settleSoon);

  const telling = new Set<string>();
  async function tellComputerSettings(deviceId: string): Promise<void> {
    const changed = saved.started.flatMap((record) => {
      const bot = record.deviceId === deviceId ? store.bot(record.parent.botId) : undefined;
      if (!bot) return [];
      const { approvals } = limitsOf(bot, record.parent.threadId), readOnly = approvals === "read-only";
      return readOnly === Boolean(record.toldReadOnly) ? [] : [{ record, readOnly }];
    });
    if (!changed.length || telling.has(deviceId)) return;
    telling.add(deviceId);
    try {
      await link.call(deviceId, limitRemoteThreads, { readOnly: Object.fromEntries(changed.map(({ record, readOnly }) => [record.threadId, readOnly])) });
    } catch (error) {
      if (error instanceof DeviceLinkError) return;
      throw error;
    } finally {
      telling.delete(deviceId);
    }
    for (const { record, readOnly } of changed) record.toldReadOnly = readOnly;
    save();
    await tellComputerSettings(deviceId);
  }
  function tellDevicesOnline(): void {
    if (saved.started.length) for (const { id, online } of link.devices()) if (online) void tellComputerSettings(id);
  }
  store.onChange(({ type }) => { if (type === "bot") tellDevicesOnline(); });
  link.handle(limitRemoteThreads, async ({ readOnly }, caller) => {
    for (const record of saved.hosted) {
      if (record.parentDeviceId !== caller.id) continue;
      if (record.threadId in readOnly) record.approvals = readOnly[record.threadId] ? "read-only" : undefined;
    }
    save();
    tellDevicesOnline();
    return {};
  });
  const redeliver = setInterval(() => {
    for (const record of saved.hosted) void deliver(record);
    const online = new Set(link.devices().filter((device) => device.online).map((device) => device.id));
    for (const { threadId, deviceId, parent, stopOwed } of saved.started) if (stopOwed && online.has(deviceId)) void workers.stopThreads({ id: parent.botId, name: parent.botName }, [threadId], stopOwed);
    if ([...saved.hosted, ...saved.kept].some(({ bot, threadId }) => hasQueuedSteeredMessages(bot.botId, threadId))) deps.drainQueue();
  }, REDELIVER_MS);
  redeliver.unref();

  const starting = new Map<string, Pick<Saved["started"][number], "deviceId" | "parent" | "origin" | "project" | "toldReadOnly"> & { jobId?: string; equip(threadId: string, title: string): Promise<void> }>();
  link.handle(registerRemoteThread, async ({ startId, threadId, title }, caller) => {
    const pending = starting.get(startId);
    if (!pending || pending.deviceId !== caller.id || saved.started.some((child) => child.threadId === threadId)) {
      throw new DeviceLinkError(409, "No matching thread start is pending.");
    }
    const { jobId, equip, ...started } = pending;
    if (jobId && !deps.jobs.waitForHelper(jobId, { threadId, title })) throw new DeviceLinkError(409, "The job this thread was for has ended.");
    starting.delete(startId);
    saved.started.push({ ...started, threadId, title, startedAt: Date.now(), state: "running" });
    save();
    await equip(threadId, title);
    return { registered: true };
  });

  link.handle(startRemoteThread, async (input, caller) => {
    const engines = await deps.engines();
    const picked = deps.checkModel(threadEngine(engines, input.modelSelection, input.engineNamed, deps.engineContext));
    if (!picked.ok) throw new DeviceLinkError(400, picked.error);
    const warning = signInWarning(engines, picked.selection, link.name);
    const bot = { ownerDeviceId: input.ownerDeviceId ?? caller.id, botId: input.botId };
    const placed = input.place && await takePlace(input.place).catch((error: Error) => { throw new DeviceLinkError(409, error.message); });
    const folder = placed?.folder.makeWorktreeOf ? (await deps.openWorktree(placed.folder.makeWorktreeOf)).cwd : placed?.folder.cwd;
    const createdAt = Date.now();
    const own = store.ownBot(input.botId);
    const task: TaskRecord | null = own ? store.createTask(own.id, input.title, false, undefined, picked.selection, undefined, false, true) : {
      threadId: newId(), title: threadTitleFrom(input.title), createdAt, updatedAt: createdAt, resumeCursors: {}, modelSelection: picked.selection,
      unread: false, activity: "idle", busy: false,
    };
    if (!task) throw new DeviceLinkError(409, "That bot is no longer on its device.");
    const record: HostedRemoteThread = {
      threadId: task.threadId, bot, botName: input.botName, title: task.title, parentDeviceId: caller.id, ...(input.plain ? { plain: true } : {}), toolScope: input.toolScope, apps: input.apps,
      approvals: input.approvals, parent: input.parent, depth: input.depth, startedAt: createdAt,
    };
    saved.hosted.push(record);
    unsettled.add(task.threadId);
    if (!own) {
      hosted.set(task.threadId, record);
      hostedBotRecord(bot, input.botName, task);
    }
    store.patchTask(bot.botId, task.threadId, { parent: { botId: input.parent.botId, threadId: input.parent.threadId, ...(input.worksInBotChat ? { worksInBotChat: true as const } : {}) }, ...(input.outside ? { outside: true as const } : {}) });
    if (placed && folder) {
      record.place = placed.broughtHere;
      store.placeThread(bot.botId, task.threadId, { cwd: folder, project: input.place!.project });
    }
    if (input.startId) await link.call(caller.id, registerRemoteThread, { startId: input.startId, threadId: task.threadId, title: task.title }, { timeoutMs: EQUIP_TIMEOUT_MS });
    if (input.startedByPerson && deps.neverHere()) personWentAhead(task.threadId);
    const opened = await deps.openThread(bot.botId, task.threadId, input.message, input.origin, { botId: input.botId, name: input.botName }, input.passedOn);
    if (opened.state === "failed") {
      record.reported = { messageId: "not-started", ok: false, result: opened.error, delivered: true };
      unsettled.delete(task.threadId);
      save();
      return { threadId: task.threadId, botId: input.botId, title: task.title, state: "failed" as const, error: opened.error, warning };
    }
    return { threadId: task.threadId, botId: input.botId, title: task.title, state: opened.state, ...(opened.state === "queued" ? { position: opened.position } : {}), warning };
  });

  const handingBack = new Map<string, Promise<void>>();
  const bringingFiles = new Set<Saved["started"][number]>();
  link.handle(reportRemoteThread, async (input, caller) => {
    const record = saved.started.find((started) => started.threadId === input.threadId && started.deviceId === caller.id && started.parent.threadId === input.parentThreadId);
    if (!record) throw new DeviceLinkError(404, "No thread was started from here with that id.");
    if (input.messageId !== undefined && record.handedBack === input.messageId) return { delivered: true };
    const parent = store.bot(record.parent.botId);
    const gone = parent ? null : deps.movedOut.get(record.parent.botId);
    const moved = gone ? livesOn(gone, deviceName(gone.to)) : botMoveRefusal(parent);
    record.state = input.ok && !moved ? "done" : "failed";
    record.heardAt = Date.now();
    save();
    if (moved) throw new DeviceLinkError(409, moved);
    if (input.stopped) deps.workers.stopped(record.threadId);
    else deps.returned(record.threadId);
    if (!parent || (!store.taskByThread(parent.id, record.parent.threadId) && parent.threadId !== record.parent.threadId)) return { delivered: true };
    deps.workers.lines.ended(record.parent.threadId, record.threadId, { ok: input.ok, stopped: input.stopped === true });
    bringingFiles.add(record);
    let commits: string | undefined;
    try {
      await deps.files.bring(caller.id, input.files);
      commits = record.project && await deps.projectsElsewhere().bringBack(record.deviceId, record.threadId, record.project);
    } finally { bringingFiles.delete(record); }
    const where = `#${record.title} on ${deviceName(record.deviceId)}`;
    const text = `${input.ok ? `${where} finished` : `${where} failed`} [thread id: ${record.threadId}]:\n\n${withNote(clippedReport(input.result), commits)}`;
    const report = `${record.threadId}:${input.messageId ?? newId()}`;
    if (input.stopped) {
      deps.jobs.helperResult(record.threadId, { id: report, text: withNote(endedWithoutResult(`${record.title} on ${deviceName(record.deviceId)}`, record.threadId, STOPPED_BY_PERSON), commits) });
      deps.settleLocal();
      return { delivered: true };
    }
    const handing = handingBack.get(report) ?? new Promise<void>((resolve) => deps.results.deliver(parent.id, record.parent.threadId, {
      threadId: record.threadId, id: report, text, files: input.files, peerAsk: { botId: parent.id, name: parent.name }, origin: record.origin,
      prompt: `${text}\n\n${THREAD_RESULT_NOTE}`,
      accepted: () => {
        record.handedBack = input.messageId;
        save();
        resolve();
      },
    }));
    handingBack.set(report, handing);
    await handing;
    handingBack.delete(report);
    return { delivered: true };
  });

  link.handle(remoteThreadStates, async ({ threadIds }, caller) => {
    const states: Record<string, RemoteThreadState> = {}, lastActivityAt: Record<string, number> = {};
    for (const record of saved.hosted) {
      if (record.parentDeviceId !== caller.id || !threadIds.includes(record.threadId)) continue;
      states[record.threadId] = hostedState(record);
      const task = store.taskByThread(record.bot.botId, record.threadId);
      if (task) lastActivityAt[record.threadId] = task.updatedAt ?? task.createdAt;
    }
    return { states, lastActivityAt };
  });

  function checkFields(from: BotRecord, fromThreadId: string, body: Record<string, unknown>, device: string): ReturnType<ThreadStart["check"]> {
    const named = (["skills", "mcpServers"] as const).filter((field) => (Array.isArray(body[field]) ? (body[field] as unknown[]).length : body[field]));
    const above = hostedAbove(fromThreadId);
    if (above && named.length) return { error: `Skills and MCP servers can be named only in a thread on ${deviceName(above.bot.ownerDeviceId)}, where you live. Leave them out to start this on ${device}.` };
    if (body.plain === true && named.length) return { error: "plain sends only the message: leave skills and mcp_servers out, or leave plain out." };
    return deps.threadStart.check(from, fromThreadId, body);
  }

  async function placeOn(fromThreadId: string, deviceId: string, named: string | undefined, worktree: boolean): Promise<(ProjectThere & { subfolder: string; worktree: boolean }) | { error: string } | { notThere: string } | undefined> {
    const ownFolder = store.taskByThread(store.botByThread(fromThreadId)?.id ?? "", fromThreadId)?.cwd ?? undefined;
    const asked = await deps.placeElsewhere(fromThreadId, deviceId, named ?? (worktree ? ownFolder : undefined));
    if (!asked && worktree) return { error: 'Isolation "worktree" needs a project: name it in project.' };
    if (!asked || "error" in asked || "notThere" in asked) return asked;
    const there = await deps.projectsElsewhere().put(deviceId, asked);
    return "error" in there ? there : { ...there, subfolder: asked.subfolder, worktree };
  }

  async function start(from: BotRecord, fromThreadId: string, origin: WorkOrigin, body: Record<string, unknown>, startRefusal: (deviceId: string) => Promise<string | null>, scope?: { ask(request: AskFirstRequest): Promise<AskFirstOutcome>; personWords: PersonWords; jobId?: string }, startedByPerson = false): Promise<{ status: number; body: Record<string, unknown> }> {
    const wanted = typeof body.device === "string" ? body.device : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!wanted.trim() || !title || !message) return { status: 400, body: { error: "device, title and message are required" } };
    if (title.length > 80 || /[\r\n]/.test(title)) return { status: 400, body: { error: "title must be one line of at most 80 characters" } };
    const device = onlineDevice(link, wanted);
    if (device instanceof DeviceLinkError) return { status: device.status, body: { error: device.message } };
    if (device.self) return { status: 200, body: { here: true, device: device.name } };
    const refused = await startRefusal(device.id);
    if (refused) return { status: 403, body: { error: refused } };
    const fields = checkFields(from, fromThreadId, body, device.name);
    if ("error" in fields) return { status: 400, body: fields };
    if ("existing" in fields) return { status: 200, body: { ...fields.existing, existing: true } };
    const travels = fields.servers.filter((name) => !deps.staysHere(name));
    let mcp = fields.servers.filter((name) => deps.staysHere(name)).map((name) => `${name}: not on that thread, it runs only on ${link.name}. Only servers reached by a web address go along.`);
    const asked = await scope?.ask({ tool: DEVICE_THREAD_CARD, kind: "other-device", subject: device.name, change: `#${title}\n\n${message}`, identity: device.id, oncePerScript: `${DEVICE_THREAD_CARD}:${device.id}` });
    const notStarted = refusalOf(asked, `The person did not allow starting #${title} on ${device.name}, so it did not start.`);
    if (notStarted) return { status: 403, body: { error: notStarted } };
    const refusedSince = await startRefusal(device.id);
    if (refusedSince) return { status: 403, body: { error: refusedSince } };
    const placed = await placeOn(fromThreadId, device.id, typeof body.project === "string" && body.project.trim() ? body.project.trim() : undefined, body.isolation === "worktree");
    if (placed && "error" in placed) return { status: 400, body: { error: placed.error } };
    const place = placed && !("notThere" in placed) ? placed : undefined;
    const notes = placed && "notThere" in placed ? [worksWithout(placed.notThere, device.name)] : placed?.notes ?? [];
    const sentMessage = place?.forThread.length ? `${message}\n\n[${place.forThread.join(" ")}]` : message;
    const parent = { botId: from.id, botName: from.name, threadId: fromThreadId };
    const sentOrigin: WorkOrigin = origin.kind === "user" ? { kind: "user", request: origin.request } : origin;
    const startId = newId(), limits = limitsOf(from, fromThreadId);
    starting.set(startId, { deviceId: device.id, parent, origin, project: place?.project.id, toldReadOnly: limits.approvals === "read-only", ...(scope?.jobId ? { jobId: scope.jobId } : {}),
      equip: async (id, threadTitle) => { mcp = [...await deps.threadStart.equip(from, fromThreadId, { ...fields, servers: travels }, { id, title: threadTitle }), ...mcp]; } });
    let opened: z.output<typeof startRemoteThread.output>;
    try {
      opened = await link.call(device.id, startRemoteThread, { startId, parent, title, message: sentMessage, ...(place ? { place: { path: place.path, subfolder: place.subfolder, project: place.project.id, tip: place.tip, worktree: place.worktree, commitsGoBack: place.commitsGoBack } } : {}), origin: sentOrigin, passedOn: scope?.personWords(passOn) ?? [], ...limits, depth: deps.threadDepth(fromThreadId) + 1, outside: deps.outside(fromThreadId), worksInBotChat: deps.worksInBotChat(fromThreadId), startedByPerson, botId: from.id, ownerDeviceId: hostedAbove(fromThreadId)?.bot.ownerDeviceId, botName: from.name, plain: body.plain === true, engineNamed: body.modelSelection !== undefined, modelSelection: (body.modelSelection as { instanceId: string; model: string } | undefined) ?? { instanceId: from.modelSelection.instanceId, model: from.modelSelection.model } },
        place ? { timeoutMs: RECEIVER_FETCHES_FILES_TIMEOUT_MS } : travels.length ? { timeoutMs: EQUIP_TIMEOUT_MS + 30_000 } : {});
    } catch (error) {
      if (!(error instanceof DeviceLinkError)) throw error;
      const text = error.status === 504 ? error.message : `${device.name} refused it: ${error.message}`;
      return { status: error.status === 400 || error.status === 409 ? error.status : 502, body: { error: text } };
    } finally {
      starting.delete(startId);
    }
    const registered = saved.started.find((child) => child.threadId === opened.threadId && child.deviceId === device.id);
    const alreadyBack = registered?.heardAt !== undefined;
    if (!registered) {
      saved.started.push({ threadId: opened.threadId, deviceId: device.id, title: opened.title, parent, origin, project: place?.project.id, toldReadOnly: limits.approvals === "read-only", startedAt: Date.now(), state: opened.state, heardAt: Date.now() });
    } else if (!registered.heardAt) {
      registered.state = opened.state;
      registered.heardAt = Date.now();
    }
    save();
    const taskId = scope && deps.threadStart.track(from, fromThreadId, fields, { id: opened.threadId, title: opened.title }, opened.state !== "failed");
    if (alreadyBack) deps.returned(opened.threadId);
    if (scope?.jobId && opened.state === "failed") deps.jobs.helperNotStarted(scope.jobId, opened.threadId);
    deps.workers.lines.opened(fromThreadId, { botId: opened.botId, threadId: opened.threadId, title: opened.title, device: device.name });
    if (opened.state === "failed") deps.workers.lines.set(fromThreadId, opened.threadId, { state: "failed" });
    return { status: 201, body: { ...opened, device: device.name, ...(taskId ? { taskId } : {}), ...(mcp.length ? { mcp } : {}), ...(notes.length ? { notes } : {}) } };
  }

  const heard = new Map<string, { state: RemoteThreadState; at: number }>();
  async function list(from: BotRecord): Promise<RemoteThreadRow[]> {
    const mine = saved.started.filter((record) => record.parent.botId === from.id);
    const live = new Map<string, { state: RemoteThreadState; lastActivityAt?: number }>(), offline = new Map<string, string>();
    await Promise.all([...new Set(mine.map((record) => record.deviceId))].map(async (deviceId) => {
      const device = link.devices().find((one) => one.id === deviceId) ?? { name: deviceId, online: false };
      if (!device.online) return void offline.set(deviceId, whyNotOnline(device));
      const records = mine.filter((record) => record.deviceId === deviceId);
      try {
        const answer = await link.call(deviceId, remoteThreadStates, { threadIds: records.map((record) => record.threadId) }, { timeoutMs: STATES_TIMEOUT_MS });
        for (const [threadId, state] of Object.entries(answer.states)) {
          live.set(threadId, { state, lastActivityAt: answer.lastActivityAt?.[threadId] });
          heard.set(threadId, { state, at: Date.now() });
        }
      } catch {
        offline.set(deviceId, `${device.name} didn't answer in ${STATES_TIMEOUT_MS / 1_000} s.`);
      }
    }));
    return mine.sort((a, b) => b.startedAt - a.startedAt).map((record) => {
      const now = live.get(record.threadId), heardHere = heard.get(record.threadId), away = offline.get(record.deviceId);
      const known = heardHere && heardHere.at > (record.heardAt ?? 0) ? heardHere : { state: record.state, at: record.heardAt ?? record.startedAt };
      return {
        threadId: record.threadId, title: deps.indexedTitle(record.threadId) ?? record.title, device: deviceName(record.deviceId), startedAt: record.startedAt,
        ...(now ? { state: now.state, ...(now.lastActivityAt ? { lastActivityAt: now.lastActivityAt } : {}) }
          : { state: known.state, knownAt: known.at, ...(away ? { offline: away } : {}) }),
      };
    });
  }

  const messages = createThreadMessages({ ...deps, families: saved, whyNotAgainHere });
  const workers = createWorkerThreads({ ...deps.workers, link, store, families: saved, whyNotAgainHere, outside: deps.outside, stopOwed(threadId, by) {
    saved.started.find((record) => record.threadId === threadId)!.stopOwed = by;
    save();
  } });
  const deviceOfFamilyThread = async (from: BotRecord, fromThreadId: string, threadId: string, messaging: boolean): Promise<string | undefined> =>
    await workers.deviceOf(from, fromThreadId, threadId) ?? (messaging && !deps.outside(fromThreadId) ? messages.deviceOf(from, fromThreadId, threadId) : undefined);
  const internalRoutes = (scope: {
    from: BotRecord; fromThreadId: string; origin: () => WorkOrigin; personWords: PersonWords;
    ownsThread: (botId: string, threadId: string) => boolean; startRefusal: () => string | null;
    ask: (request: AskFirstRequest) => Promise<AskFirstOutcome>;
    stopJobs: (threadIds: string[]) => Promise<Pick<Sweep, "stopped" | "finished" | "failed">>;
    jobId?: string;
  }): RouteHandler =>
    async ({ req, res, path, method, json, readBody }) => {
      const messaging = path === "/api/internal/thread-messages";
      const working = path === "/api/internal/worker-threads";
      if (path !== "/api/internal/remote-threads" && !messaging && !working) return PASS;
      if (!scope.ownsThread(scope.from.id, scope.fromThreadId)) return json(res, 403, { error: "source conversation does not belong to sender" });
      if (messaging || working) {
        if (method !== "POST") return PASS;
        const body = await readBody(req, 200_000);
        if (working && body.action === "stop" && body.all === true) return json(res, 200, { text: await workers.stopAll(scope.from, scope.fromThreadId, scope.stopJobs) });
        const label = messages.label(scope.from.id, scope.fromThreadId);
        if (body.action !== "stop") {
          const keptOff = await deviceOfFamilyThread(scope.from, scope.fromThreadId, String(body.thread_id).trim(), messaging)
            .then((deviceId) => (deviceId === undefined ? null : whyNotOn(scope.from.id, scope.fromThreadId, deviceId)))
            .catch((error: unknown) => {
              if (error instanceof DeviceLinkError) return error;
              throw error;
            });
          if (keptOff instanceof DeviceLinkError) return json(res, 502, { error: keptOff.message });
          if (keptOff) return json(res, 403, { error: keptOff });
        }
        const acted = await workers.act(scope.from, scope.fromThreadId, label, scope.origin(), scope.personWords, messaging ? { ...body, action: "message" } : body);
        if (acted.status === 200 && messaging && "label" in acted.body) {
          const messaged = saved.started.find((record) => record.threadId === String(body.thread_id).trim());
          if (messaged) {
            messaged.state = "running";
            save();
            deps.workers.messaged(messaged.threadId);
          }
          const waitedFor = scope.jobId ? workers.threadUnder(scope.fromThreadId, String(body.thread_id).trim()) : undefined;
          if (waitedFor) deps.jobs.waitForHelper(scope.jobId!, waitedFor);
          store.appendMessage(scope.fromThreadId, {
            role: "bot", kind: "activity",
            tool: { name: serverLine(conversationLanguage(scope.fromThreadId), "server.threadMessages.sent", { thread: acted.body.label, device: acted.body.device }), ok: true },
          });
        }
        if (acted.status !== 403 || !messaging || deps.outside(scope.fromThreadId)) return json(res, acted.status, acted.body);
        const sent = await messages.send(scope.from, scope.fromThreadId, scope.origin(), scope.personWords, body);
        const refused = sent.status === 403 || sent.status === 404;
        return json(res, refused ? 403 : sent.status, refused ? { error: notYoursToMessage(String(body.thread_id).trim()) } : sent.body);
      }
      if (method === "GET") return json(res, 200, { threads: await list(scope.from) });
      if (method !== "POST") return PASS;
      const started = await start(scope.from, scope.fromThreadId, scope.origin(), await readBody(req, 200_000),
        async (deviceId) => scope.startRefusal() ?? whyNotOn(scope.from.id, scope.fromThreadId, deviceId), scope);
      return json(res, started.status, started.body);
    };

  const routes: RouteHandler = async ({ req, res, path, method, auth, json, readBody }) => {
    const asked = /^\/api\/bots\/([^/]+)\/(devices|device-threads)$/.exec(path);
    const bot = asked && ownerOrAdmin(auth) ? store.bot(decodeURIComponent(asked[1]!)) : undefined;
    if (!bot) return PASS;
    if (asked![2] === "devices") return method === "GET" ? json(res, 200, { devices: link.devices() }) : PASS;
    if (method !== "POST") return PASS;
    const body = await readBody(req, 200_000);
    const threadId = typeof body.threadId === "string" ? body.threadId : "";
    if (!store.taskByThread(bot.id, threadId) && bot.threadId !== threadId) return json(res, 404, { error: "That conversation is not this bot's." });
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const byPerson = pressedByPerson(auth, req, deps.desktopManaged);
    const started = await start(bot, threadId, workOrigin({ role: "user", kind: "text", text: message }),
      { device: body.device, title: message.split("\n", 1)[0]!.trim().slice(0, 80), message },
      async (deviceId) => (byPerson ? null : whyNotOn(bot.id, threadId, deviceId)), undefined, byPerson);
    return json(res, started.status, started.body);
  };

  function keepOpened(fromThreadId: string, task: TaskRecord): void {
    const bot = hostedFor(fromThreadId);
    if (!bot) return;
    task.modelSelection ??= structuredClone(asBots.get(bot.botId)!.modelSelection);
    saved.kept.push({ threadId: task.threadId, bot });
    save();
  }

  function hostMoved({ threadId, title, bot, botName, parent, trackedBy, depth, toolScope, apps, approvals, plain, askedByPerson, goesOn }: MovedThread, sent: TaskRecord, place: WorkBroughtHere): void {
    const own = store.ownBot(bot.botId), opener = parent && { botId: parent.botId, threadId: parent.threadId };
    const isAtHome = trackedBy === link.id || (opener !== undefined && Boolean(store.taskByThread(opener.botId, opener.threadId)));
    const task = { ...sent, parent: opener && !isAtHome ? { ...sent.parent, ...opener } : undefined, ...(parent && isAtHome ? { openedBy: sent.openedBy ?? { botId: parent.botId, name: parent.botName, threadId: parent.threadId, at: sent.createdAt } } : {}) };
    saved.started = saved.started.filter((one) => one.threadId !== threadId);
    if (own) store.patchBot(own.id, { tasks: [task, ...(own.tasks ?? []).filter((one) => one.threadId !== threadId)] });
    else hostedBotRecord(bot, botName, task);
    if (isAtHome) {
      if (!own) saved.kept.push({ threadId, bot, limits: { ...UNKNOWN_LIMITS, ...(apps ? { apps } : {}), toolScope, approvals } });
      return save();
    }
    const record: HostedRemoteThread = {
      threadId, bot, botName, title, parentDeviceId: trackedBy, parent: parent ?? { botId: bot.botId, botName, threadId }, ...(parent ? {} : { answersNobody: true }), ...(plain ? { plain } : {}),
      depth, toolScope, apps, approvals, startedAt: task.createdAt, place,
    };
    const toldBefore = goesOn ? null : lastOutcome(store.activePath(threadId));
    if (toldBefore) record.reported = { ...toldBefore, delivered: true };
    saved.hosted = [...saved.hosted.filter((one) => one.threadId !== threadId), record];
    unsettled.add(threadId);
    if (!own) hosted.set(threadId, record);
    save();
    if (askedByPerson && deps.neverHere()) personWentAhead(threadId);
    store.patchTask(bot.botId, threadId, { unread: task.unread });
  }

  function moveIdentity(from: BotRecord, threadId: string): Omit<MovedThread, "threadId" | "title" | "modelSelection" | "goesOn" | "askedByPerson"> {
    const record = saved.hosted.find((one) => one.threadId === threadId);
    if (record) return { bot: record.bot, botName: record.botName, ...(record.answersNobody ? {} : { parent: record.parent }), trackedBy: record.parentDeviceId, ...(record.plain ? { plain: true } : {}), depth: record.depth, ...limitsOf(from, threadId) };
    const parentId = store.taskByThread(from.id, threadId)?.openedBy?.threadId;
    return {
      bot: hostedFor(threadId) ?? { ownerDeviceId: link.id, botId: from.id }, botName: from.name, trackedBy: link.id,
      ...(parentId ? { parent: { botId: from.id, botName: from.name, threadId: parentId } } : {}), depth: Math.max(1, deps.threadDepth(threadId)), ...limitsOf(from, threadId),
    };
  }

  function letGo(botId: string, threadId: string): void {
    saved.hosted = saved.hosted.filter((one) => one.threadId !== threadId);
    saved.kept = saved.kept.filter((one) => one.threadId !== threadId);
    hosted.delete(threadId);
    unsettled.delete(threadId);
    store.deleteTask(botId, threadId);
    save();
  }

  link.handle(threadMovedTo, async ({ threadId, to, goesOn }, caller) => {
    const record = saved.started.find((one) => one.threadId === threadId && [one.deviceId, to].includes(caller.id));
    if (record) Object.assign(record, { deviceId: to, state: goesOn ? "running" : "done" });
    save();
    return {};
  });

  function movedAway(from: BotRecord, thread: TaskRecord, deviceId: string, project: string, goesOn: boolean): void {
    const parent = { botId: from.id, botName: from.name, threadId: thread.openedBy?.threadId ?? thread.threadId };
    const asked = store.activePath(thread.threadId).findLast((row) => row.role === "user");
    saved.started = [...saved.started.filter((one) => one.threadId !== thread.threadId), {
      threadId: thread.threadId, deviceId, title: thread.title, parent, origin: workOrigin(asked), project, startedAt: thread.createdAt, state: goesOn ? "running" : "done",
      toldReadOnly: limitsOf(from, thread.threadId).approvals === "read-only",
    }];
    save();
  }

  function stayedAfterAll(threadId: string): void {
    saved.started = saved.started.filter((one) => one.threadId !== threadId);
    save();
  }

  function keepUnder(bot: HostedBot, from: BotRecord, threadIds: string[]): void {
    const moving = (from.tasks ?? []).filter((task) => threadIds.includes(task.threadId));
    if (!moving.length) return;
    const archivedAt = Date.now();
    for (const task of moving) hostedBotRecord(bot, "", { ...task, modelSelection: task.modelSelection ?? from.modelSelection, archivedAt: task.archivedAt ?? archivedAt });
    saved.kept.push(...moving.map((task) => ({ threadId: task.threadId, bot })));
    store.patchBot(from.id, { tasks: (from.tasks ?? []).filter((task) => !threadIds.includes(task.threadId)) });
  }

  const waitsElsewhere = (threadId: string) => saved.started.some((record) => record.parent.threadId === threadId && (bringingFiles.has(record) || ["running", "queued", "waiting-on-you"].includes(record.state)));
  const hosts = (botId: string) => asBots.has(botId);
  const hostedBots = () => [...asBots.values()];
  const hostedDepth = (threadId: string) => saved.hosted.find((record) => record.threadId === threadId)?.depth;
  const startedThread = (threadId: string): { title: string; state: RemoteThreadState } | undefined => {
    const record = saved.started.find((one) => one.threadId === threadId);
    return record && { title: deps.indexedTitle(threadId) ?? record.title, state: record.state };
  };
  const startedLive = (threadId: string) => ["running", "queued", "waiting-on-you"].includes(startedThread(threadId)?.state ?? "");
  return { whyNotOn, mayReadOn, whyNotAgainHere, personWentAhead, wentAheadOnNever: (threadId: string) => wentAhead.has(threadId), forgetWhoWentAhead, worksForABotOn, startedThread, startedLive, internalRoutes, personas, readToOpen, queueWaitsForRead, routes, slotOwner, limitsOf, hostedFor, hostedDepth, hosts, hostedBots, keepOpened, keepUnder, hostMoved, moveIdentity, letGo, movedAway, stayedAfterAll, settleSoon, families: saved, owesResult, reportOnItsWay, waitsElsewhere, stopThreads: workers.stopThreads };
}
