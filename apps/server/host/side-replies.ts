import type { RuntimeEvent, SideExchange, SteerOutcome } from "../contracts.ts";
import type { Checklist } from "../batch-checklist.ts";
import { derivedLabel } from "../harness/derived-status.ts";
import { redactSecretsInText } from "../redact.ts";
import { burstNote, continuationNote, engineFraming, SIDE_PROMPT_MAX_CHARS, sideReplyPrompt, sideReplyText, steerNote, unsortedNote, type SideRunning } from "../side-reply-prompt.ts";
import { sideTranscript, sinceCompaction, type SavedResults, type TranscriptRow } from "./side-transcript.ts";

export const SIDE_REPLY_TIMEOUT_MS = 45_000;
export const ENGINE_QUESTION_MS = 20_000;
export const FILE_LOOK_MS = 8_000;
export const FILE_LOOK_ROUNDS = 3;
/** How long a turn that has said and done nothing yet counts as just started: a message then is part of the same burst. */
export const BURST_MS = 30_000;
/** How long a burst waits for a turn the host has begun but the engine has not started yet, before queueing instead. */
const LAUNCH_WAIT_MS = 15_000;
const STEP_CHARS = 90;
const KEPT_STEPS = 12;
const KEPT_SAID = 4;

export type SideWriter = (prompt: string, options: { signal: AbortSignal; timeoutMs: number; readFiles?: { folder: string; rounds: number }; toolFree?: true }) => Promise<string>;

export interface SideAuthor {
  write: SideWriter;
  /** The working folder the reply may read, where the engine gives its one-off call read-only file tools. */
  folder?: string;
}

export type RunningTurnQuestion = (question: string, history: readonly SideExchange[], signal: AbortSignal) => Promise<string>;

export interface SideRequest {
  botId: string;
  threadId: string;
  /** The person's row, already in the transcript. */
  messageId: string;
  text: string;
  /** The person's words as the engine reads them. */
  prompt: string;
}

export interface SideSendFacts {
  /** The person typed it themselves: not an app, a teammate, a routine or a relayed external line. */
  personsOwn: boolean;
  /** Said on a Live call. */
  spoken: boolean;
  images: boolean;
  command: boolean;
  /** What the person chose for a follow-up, when they chose. */
  followUp?: string;
  /** A room thread: several people and bots share it, its messages queue for the room's next turn and routing picks
   * who answers, so a working bot never answers there on the side. */
  room: boolean;
  /** Their own chat with the bot: no routine run, internal turn or confined proactive thread. */
  oneOnOne: boolean;
  /** The turn waits on the person (a question, a sign-in) or on their choice of computer: the message is that answer. */
  waitingOnPerson: boolean;
  writer: boolean;
}

/** Whether a message sent while the bot works gets a quick reply instead of the old steer-or-queue path. */
export function repliesWhileWorking(facts: SideSendFacts): boolean {
  return facts.personsOwn && !facts.spoken && !facts.images && !facts.command && (facts.followUp === undefined || facts.followUp === "steer") &&
    !facts.room && facts.oneOnOne && !facts.waitingOnPerson && facts.writer;
}

export type SideOutcome = "steered" | "queued" | "folded" | "dropped" | "fallback";

export interface SideRepliesDeps<R extends SideRequest> {
  writer(botId: string, threadId: string): SideAuthor | null;
  bot(botId: string): { name: string; soul?: string } | null | undefined;
  transcript(threadId: string): readonly TranscriptRow[];
  savedResults(botId: string, threadId: string): SavedResults;
  runningTurnQuestion(threadId: string): RunningTurnQuestion | null;
  checklist(botId: string, threadId: string): Checklist | null;
  threads(botId: string, threadId: string): readonly SideRunning[];
  /** The thread's turn still runs. */
  busy(botId: string, threadId: string): boolean;
  /** The running turn's engine takes input mid-turn. */
  canSteer(threadId: string): boolean;
  steer(request: R, prompt: string): Promise<SteerOutcome>;
  /** Queued ahead of the thread's queue, as the person's row, so the continuation runs it first. */
  queueNext(request: R, prompt: string): void;
  pause?(request: R, prompt: string): Promise<void>;
  /** The quick reply, a bot message of its own outside any turn. */
  post(threadId: string, text: string): void;
  timeoutMs?: number;
  engineMs?: number;
  fileLookMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

interface Progress {
  turnId?: string;
  startedAt: number;
  heardAt: number;
  openSteps: Map<string, { step: string; at: number }>;
  subagents: Map<string, { title: string; at: number }>;
  status?: string;
  steps: string[];
  latest?: { step: string; at: number };
  said: string[];
  asked: SideExchange[];
  cancel: AbortController;
}

const textOf = (row: TranscriptRow) => (row.kind === "text" && typeof row.text === "string" ? row.text.trim() : "");

/** The request the running turn works on: the person's last message that started a turn of its own. */
export function runningAsk(all: readonly TranscriptRow[], newMessageId: string): string {
  const { rows } = sinceCompaction(all);
  return textOf(rows.findLast((row) => row.id !== newMessageId && row.role === "user" && !row.steered && textOf(row)) ?? { id: "", role: "", kind: "" });
}

function checklistState(list: Checklist | null): { title?: string; done: number; total: number; next?: string } | undefined {
  if (!list?.items.length) return undefined;
  const done = list.items.filter((item) => item.state !== "open").length;
  const next = list.items.find((item) => item.state === "open")?.text;
  return { ...(list.title ? { title: list.title } : {}), done, total: list.items.length, ...(next ? { next } : {}) };
}

type AsideFailureKind = "failed" | "empty" | "timeout" | "cancelled";

class AsideFailure extends Error {
  readonly outcome: AsideFailureKind;
  constructor(outcome: AsideFailureKind, message: string) {
    super(message);
    this.outcome = outcome;
  }
}

const reason = (error: unknown) => (error instanceof Error ? redactSecretsInText(error.message).slice(0, 160) : "unknown");

async function attempt(write: (signal: AbortSignal) => Promise<string>, timeoutMs: number, cancel: AbortSignal): Promise<string> {
  const abort = new AbortController();
  let stoppedBy: "timeout" | "cancelled" | undefined;
  const stopped = new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(new AsideFailure(stoppedBy ?? "cancelled", stoppedBy === "timeout" ? "timed out" : "cancelled")), { once: true }));
  const stop = (why: "timeout" | "cancelled") => { stoppedBy ??= why; abort.abort(); };
  const onCancel = () => stop("cancelled");
  const timer = setTimeout(() => stop("timeout"), timeoutMs);
  timer.unref?.();
  if (cancel.aborted) onCancel();
  else cancel.addEventListener("abort", onCancel, { once: true });
  try {
    const raw = await Promise.race([write(abort.signal), stopped]);
    if (!raw.trim()) throw new AsideFailure("empty", "empty answer");
    const reply = sideReplyText(raw);
    if (!reply) throw new AsideFailure("failed", "unusable answer");
    return reply;
  } catch (error) {
    throw error instanceof AsideFailure ? error : new AsideFailure(stoppedBy ?? "failed", reason(error));
  } finally {
    clearTimeout(timer);
    cancel.removeEventListener("abort", onCancel);
    stopped.catch(() => undefined);
    abort.abort();
  }
}

export function createSideReplies<R extends SideRequest>(deps: SideRepliesDeps<R>) {
  const now = deps.now ?? Date.now;
  const progress = new Map<string, Progress>();
  /** Bursts waiting for their thread's turn to start on its engine. */
  const launches = new Map<string, Array<(started: boolean) => void>>();
  const chains = new Map<string, Promise<unknown>>();
  const handled = new Map<string, Promise<SideOutcome>>();

  const steerable = (request: R) => deps.busy(request.botId, request.threadId) && deps.canSteer(request.threadId);

  const NEVER = new AbortController().signal;

  const run = async (request: R, path: string, startedAt: number, write: (signal: AbortSignal) => Promise<string>, timeoutMs: number): Promise<string | null> => {
    const live = progress.get(request.threadId);
    try {
      const reply = await attempt(write, timeoutMs, live?.cancel.signal ?? NEVER);
      if (live) live.asked = [...live.asked, { question: request.text, response: reply }];
      deps.log?.(`side reply: done by ${path} in ${request.threadId} after ${now() - startedAt} ms`);
      return reply;
    } catch (error) {
      const outcome = error instanceof AsideFailure ? error.outcome : "failed";
      deps.log?.(`side reply: ${outcome} by ${path} in ${request.threadId} after ${now() - startedAt} ms (${reason(error)})`);
      return null;
    }
  };

  const write = async (request: R): Promise<string | null> => {
    const startedAt = now();
    const bot = deps.bot(request.botId);
    if (!bot) return null;
    const live = progress.get(request.threadId);
    const ask = live && deps.busy(request.botId, request.threadId) ? deps.runningTurnQuestion(request.threadId) : null;
    if (ask) {
      const question = `${engineFraming({ name: bot.name, notesNow: steerable(request) })}\n\n${request.text}`;
      const history = live?.asked ?? [];
      const answered = await run(request, "the running engine", startedAt, (signal) => ask(question, history, signal), deps.engineMs ?? ENGINE_QUESTION_MS);
      if (answered || live?.cancel.signal.aborted) return answered;
    }
    const author = deps.writer(request.botId, request.threadId);
    if (!author) return null;
    const all = deps.transcript(request.threadId);
    const upTo = all.findIndex((row) => row.id === request.messageId);
    const rows = upTo < 0 ? all : all.slice(0, upTo);
    const at = now();
    const input = {
      name: bot.name,
      soul: bot.soul,
      task: {
        ask: runningAsk(rows, request.messageId),
        ranMs: live ? at - live.startedAt : 0,
        silentMs: live ? at - live.heardAt : 0,
        ...(live?.status ? { status: live.status } : {}),
        running: [...(live?.openSteps.values() ?? [])].map((open) => ({ label: open.step, ms: at - open.at })),
        alongside: [...[...(live?.subagents.values() ?? [])].map((sub) => ({ label: sub.title, ms: at - sub.at })), ...deps.threads(request.botId, request.threadId)],
        checklist: checklistState(deps.checklist(request.botId, request.threadId)),
      },
      conversation: "",
      earlierAsides: live?.asked ?? [],
      message: request.text,
      notesNow: steerable(request),
    };
    const room = SIDE_PROMPT_MAX_CHARS - sideReplyPrompt({ ...input, readsFolder: true }).length - "(nothing yet)".length;
    if (room <= 0) return null;
    const conversation = sideTranscript(rows, bot.name, deps.savedResults(request.botId, request.threadId), room);
    const prompt = (readsFolder: boolean) => {
      const text = sideReplyPrompt({ ...input, conversation, readsFolder });
      if (text.length > SIDE_PROMPT_MAX_CHARS) throw new Error("the side prompt is over its size");
      return text;
    };
    const left = () => (deps.timeoutMs ?? SIDE_REPLY_TIMEOUT_MS) - (now() - startedAt);
    if (author.folder) {
      const readFiles = { folder: author.folder, rounds: FILE_LOOK_ROUNDS };
      const timeoutMs = Math.min(deps.fileLookMs ?? FILE_LOOK_MS, left());
      const reply = await run(request, "the conversation and the working folder", startedAt, (signal) => author.write(prompt(true), { signal, timeoutMs, readFiles }), timeoutMs);
      if (reply || live?.cancel.signal.aborted) return reply;
    }
    const timeoutMs = left();
    return run(request, "the conversation", startedAt, (signal) => author.write(prompt(false), { signal, timeoutMs, toolFree: true }), timeoutMs);
  };

  const passOn = async (request: R, reply: string): Promise<SideOutcome> => {
    if (steerable(request)) {
      const outcome = await deps.steer(request, `${request.prompt}\n\n${steerNote(reply)}`).catch((): SteerOutcome => "indeterminate");
      if (outcome !== "refused") return "steered";
    }
    deps.queueNext(request, `${request.prompt}\n\n${continuationNote(reply)}`);
    return "queued";
  };

  /** A turn that started moments ago and has neither said nor done anything: the new message is the rest of its ask. */
  const justStarted = (request: R): boolean => {
    const live = progress.get(request.threadId);
    return deps.busy(request.botId, request.threadId) && (!live || (!live.said.length && !live.steps.length && now() - live.startedAt < BURST_MS));
  };

  /** Resolves true once the thread's turn has started on its engine, false when it ends first or `ms` passes. */
  const engineStarted = (threadId: string, ms: number): Promise<boolean> => new Promise((resolve) => {
    const done = (started: boolean) => {
      clearTimeout(timer);
      const left = (launches.get(threadId) ?? []).filter((one) => one !== done);
      if (left.length) launches.set(threadId, left); else launches.delete(threadId);
      resolve(started);
    };
    const timer = setTimeout(() => done(false), ms);
    timer.unref?.();
    launches.set(threadId, [...(launches.get(threadId) ?? []), done]);
  });

  const fold = async (request: R): Promise<SideOutcome> => {
    const prompt = `${request.prompt}\n\n${burstNote(runningAsk(deps.transcript(request.threadId), request.messageId))}`;
    if (deps.canSteer(request.threadId)) {
      let outcome = await deps.steer(request, prompt).catch((): SteerOutcome => "indeterminate");
      // the host has begun the turn but its engine has not started it yet, so nothing can take the words: wait for it
      if (outcome === "refused" && !progress.has(request.threadId) && deps.busy(request.botId, request.threadId)
        && await engineStarted(request.threadId, LAUNCH_WAIT_MS)) {
        outcome = await deps.steer(request, prompt).catch((): SteerOutcome => "indeterminate");
      }
      if (outcome !== "refused") return "folded";
    } else if (deps.pause) {
      await deps.pause(request, prompt);
      return "folded";
    }
    deps.queueNext(request, prompt);
    return "queued";
  };

  const act = async (request: R): Promise<SideOutcome> => {
    if (justStarted(request)) return fold(request);
    const turn = progress.get(request.threadId);
    const reply = await write(request);
    if (!reply) {
      const outcome = deps.canSteer(request.threadId)
        ? await deps.steer(request, `${request.prompt}\n\n${unsortedNote()}`).catch((): SteerOutcome => "indeterminate")
        : "refused";
      if (outcome === "refused") deps.queueNext(request, request.prompt);
      return "fallback";
    }
    if (!deps.busy(request.botId, request.threadId) || progress.get(request.threadId) !== turn) {
      deps.queueNext(request, request.prompt);
      return "dropped";
    }
    deps.post(request.threadId, reply);
    return passOn(request, reply);
  };

  return {
    /** Whether a quick reply can be written for this thread's bot now. */
    available(botId: string, threadId: string): boolean {
      return Boolean(deps.writer(botId, threadId) && deps.bot(botId));
    },

    latestStep(threadId: string): { step: string; at: number } | undefined {
      return progress.get(threadId)?.latest;
    },

    /** Handles one message; a thread's messages are handled in the order they came. Never throws. */
    handle(request: R): Promise<SideOutcome> {
      const earlier = handled.get(request.messageId);
      if (earlier) return earlier;
      const before = chains.get(request.threadId) ?? Promise.resolve();
      const run = before.then(() => act(request)).catch((error: unknown) => {
        deps.log?.(`side reply: failed in ${request.threadId} (${reason(error)})`);
        return "fallback" as const;
      });
      chains.set(request.threadId, run);
      handled.set(request.messageId, run);
      void run.finally(() => {
        if (chains.get(request.threadId) === run) chains.delete(request.threadId);
      });
      return run;
    },

    onEvent(event: RuntimeEvent): void {
      const { threadId } = event;
      if (event.type === "turn.started") {
        progress.get(threadId)?.cancel.abort();
        progress.set(threadId, { turnId: event.turnId, startedAt: now(), heardAt: now(), openSteps: new Map(), subagents: new Map(), steps: [], said: [], asked: [], cancel: new AbortController() });
        for (const done of launches.get(threadId) ?? []) done(true);
        return;
      }
      if (event.type === "turn.completed" || event.type === "session.exited") {
        const ending = progress.get(threadId);
        if (event.turnId && ending?.turnId && event.turnId !== ending.turnId) return;
        ending?.cancel.abort();
        progress.delete(threadId);
        for (const done of launches.get(threadId) ?? []) done(false);
        return;
      }
      const live = progress.get(threadId);
      if (!live || (event.turnId && live.turnId && event.turnId !== live.turnId)) return;
      live.heardAt = now();
      if (event.type === "item.started" && event.itemType === "tool") {
        const step = derivedLabel(event, "en", undefined, STEP_CHARS)?.label;
        if (step && live.steps.at(-1) !== step) live.steps = [...live.steps, step].slice(-KEPT_STEPS);
        if (step) live.latest = { step, at: now() };
        if (event.itemId && !event.subagentId) live.openSteps.set(event.itemId, { step: step ?? event.title ?? "a step", at: now() });
      } else if (event.type === "item.completed" && event.itemType === "tool" && event.itemId) {
        live.openSteps.delete(event.itemId);
      } else if (event.type === "subagent.started") {
        live.subagents.set(event.subagentId, { title: event.title, at: now() });
      } else if (event.type === "subagent.completed") {
        live.subagents.delete(event.subagentId);
      } else if (event.type === "turn.progress" && event.label) {
        live.status = event.label;
      } else if (event.type === "item.completed" && event.itemType === "assistant_text" && event.text.trim()) {
        live.said = [...live.said, event.text.replace(/\s+/g, " ").trim().slice(0, 300)].slice(-KEPT_SAID);
      }
    },
  };
}

export type SideReplies<R extends SideRequest> = ReturnType<typeof createSideReplies<R>>;
