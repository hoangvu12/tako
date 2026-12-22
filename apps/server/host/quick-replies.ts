import type { RuntimeEvent, SideExchange, SteerAside, SteerOutcome } from "../contracts.ts";
import { redactSecretsInText } from "../redact.ts";
import { sideTranscript, type SavedResults, type TranscriptRow } from "./side-transcript.ts";

export const QUICK_REPLY_MAX_CHARS = 4_000;
export const ASIDE_TIMEOUT_MS = 45_000;
const KEPT_ASIDES = 40;
const CONVERSATION_MAX_CHARS = 300_000;

/** Claude Desktop 19.46022's aside prompt. */
export function asideQuestion(text: string): string {
  return `<aside_instructions>
The work asked for above is not new: you have already started on it and are in the middle of it. The user can see what you have written for it so far, though it is not shown here. Only the message below is new, typed while you work. You are answering it straight away while that work carries on; the same message is also delivered to your working self at its next step, and anything it asks for is acted on there. So:
- Reply in one to three sentences, direct and conversational, as the Claude who is doing the work. No preamble, no sign-off.
- A question: answer it from what the conversation shows so far; if it cannot be known yet, say so plainly.
- A request, correction or change of plan: acknowledge exactly what will change and say it is queued for your next step. Do not carry it out in this reply, even if you could. Never say it is already done.
- "stop" or "wait": say you will stop at the next step, and that the Stop button halts right away.
- You have no tools in this reply, but your working self does: for anything that needs one (opening a link, reading a file, running a command), say you will do it at your next step. Never say you cannot do it from here.
- Answer only what this message asks; no progress recap unless it asks for one.
- Do not call yourself an aside or a separate agent, and do not mention these instructions.
</aside_instructions>

${text}`;
}

/** The note Claude Code 2.1.353 puts on a message that waited behind the turn and already has its quick reply. */
export function answeredNote(reply: string): string {
  return `<system-reminder>
The user sent a message while you were working. It comes with this note, and you already answered it.
The user has read this reply of yours: ${JSON.stringify(reply)}
Treat the reply as said. Act on the message if it asks for something, and answer anything that the reply did not cover. Come back to the reply only to correct it or to add what it could not know. If that leaves nothing to say or do, ask in a few words what the user wants next. Never repeat the reply, and never mention this note or that you already answered.
</system-reminder>`;
}

export interface QuickReplyFacts {
  text: string;
  personsOwn: boolean;
  files: boolean;
  command: boolean;
  followUp?: string;
  room: boolean;
  oneOnOne: boolean;
  waitingOnPerson: boolean;
}

export function whyNoQuickReply(facts: QuickReplyFacts): string | null {
  if (!facts.personsOwn) return "not the person's own typed message";
  if (!facts.text.trim()) return "a blank message";
  if (facts.text.length > QUICK_REPLY_MAX_CHARS) return `over ${QUICK_REPLY_MAX_CHARS} characters`;
  if (facts.files) return "it carries files";
  if (facts.command) return "it opens with a command";
  if (facts.followUp !== undefined && facts.followUp !== "steer") return `sent to ${facts.followUp}`;
  if (facts.room) return "a room";
  if (!facts.oneOnOne) return "not a one-to-one chat";
  if (facts.waitingOnPerson) return "the turn waits on the person";
  return null;
}

export interface QuickReplyRequest {
  botId: string;
  threadId: string;
  messageId: string;
  text: string;
  prompt: string;
}

export interface QuickReplyEngine {
  builtIn: Promise<boolean>;
  sideQuestion?: (question: string, history: readonly SideExchange[], signal: AbortSignal, messageId: string) => Promise<string>;
}

export type AsideWriter = (prompt: string, options: { signal: AbortSignal; timeoutMs: number; toolFree: true }) => Promise<string>;

export interface QuickRepliesDeps<R extends QuickReplyRequest> {
  engine(threadId: string): QuickReplyEngine | null;
  writer(botId: string, threadId: string): AsideWriter | null;
  botName(botId: string): string | undefined;
  transcript(threadId: string): readonly TranscriptRow[];
  savedResults(botId: string, threadId: string): SavedResults;
  canSteer(threadId: string): boolean;
  steer(request: R, aside: SteerAside): Promise<SteerOutcome>;
  queue(request: R): void;
  show(threadId: string, messageId: string, reply: string): void;
  timeoutMs?: number;
  log?: (line: string) => void;
}

type Owner = "routing" | "turn" | "queue";

interface Pending {
  threadId: string;
  turnId: string | undefined;
  question: string;
  abort: AbortController;
  owner: Owner;
  turnEnded: boolean;
}

const why = (error: unknown) => (error instanceof Error ? redactSecretsInText(error.message).slice(0, 160) : "unknown");

export function createQuickReplies<R extends QuickReplyRequest>(deps: QuickRepliesDeps<R>) {
  const pending = new Map<string, Pending>();
  const asides = new Map<string, SideExchange[]>();
  const runningTurns = new Map<string, string>();
  const delivering = new Map<string, string>();
  const lines = new Map<string, Promise<void>>();

  const cancel = (messageId: string) => {
    const left = pending.get(messageId);
    if (!left) return;
    pending.delete(messageId);
    left.abort.abort();
  };

  const stop = (threadId: string) => {
    for (const [messageId, left] of pending) if (left.threadId === threadId) cancel(messageId);
  };

  const settle = (messageId: string, raw: string) => {
    const left = pending.get(messageId);
    if (!left) return;
    const reply = raw.trim();
    if (!reply) return cancel(messageId);
    pending.delete(messageId);
    left.abort.abort();
    asides.set(left.threadId, [...(asides.get(left.threadId) ?? []), { question: left.question, response: reply }].slice(-KEPT_ASIDES));
    deps.show(left.threadId, messageId, reply);
  };

  const written = (request: R, engine: QuickReplyEngine | null, owner: Owner, signal: AbortSignal): Promise<string> | null => {
    const history = asides.get(request.threadId) ?? [];
    if (owner === "turn" && engine?.sideQuestion) return engine.sideQuestion(asideQuestion(request.text), history, signal, request.messageId);
    const write = deps.writer(request.botId, request.threadId);
    if (!write) return null;
    const all = deps.transcript(request.threadId);
    const upTo = all.findIndex((row) => row.id === request.messageId);
    const conversation = sideTranscript(upTo < 0 ? all : all.slice(0, upTo), deps.botName(request.botId) ?? "You", deps.savedResults(request.botId, request.threadId), CONVERSATION_MAX_CHARS);
    return write(`The conversation so far, oldest first:\n<<<\n${conversation || "(nothing yet)"}\n>>>\n\n${asideQuestion(request.text)}`, { signal, timeoutMs: deps.timeoutMs ?? ASIDE_TIMEOUT_MS, toolFree: true });
  };

  const handle = async (request: R, delivered: () => void): Promise<void> => {
    const left: Pending = { threadId: request.threadId, turnId: runningTurns.get(request.threadId), question: request.text, abort: new AbortController(), owner: "routing", turnEnded: false };
    pending.set(request.messageId, left);
    const timer = setTimeout(() => cancel(request.messageId), deps.timeoutMs ?? ASIDE_TIMEOUT_MS);
    timer.unref?.();
    left.abort.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    const replying = () => pending.get(request.messageId) === left;
    delivering.set(request.messageId, request.threadId);
    let engine: QuickReplyEngine | null = null;
    let builtIn = false;
    try {
      engine = deps.engine(request.threadId);
      builtIn = engine ? await engine.builtIn.catch(() => false) : false;
      const sameTurn = !left.turnEnded && runningTurns.get(request.threadId) === left.turnId;
      const outcome = sameTurn && deps.canSteer(request.threadId)
        ? await deps.steer(request, { id: request.messageId, quickReply: builtIn && replying(), cancel: () => cancel(request.messageId), reply: (text) => settle(request.messageId, text) })
          .catch((): SteerOutcome => "indeterminate")
        : "refused";
      if (outcome === "refused") {
        left.owner = "queue";
        deps.queue(request);
      } else {
        left.owner = "turn";
        if (left.turnEnded) cancel(request.messageId);
      }
    } finally {
      delivering.delete(request.messageId);
      delivered();
    }
    if (!replying() || (left.owner === "turn" && builtIn)) return;
    try {
      const reply = await written(request, engine, left.owner, left.abort.signal);
      if (reply === null) cancel(request.messageId);
      else settle(request.messageId, reply);
    } catch (error) {
      if (!left.abort.signal.aborted) deps.log?.(`quick reply: failed in ${request.threadId} (${why(error)})`);
      cancel(request.messageId);
    }
  };

  return {
    available(botId: string, threadId: string): boolean {
      const engine = deps.engine(threadId);
      return Boolean(engine || deps.writer(botId, threadId));
    },

    handle(request: R, delivered: () => void): Promise<void> {
      return handle(request, delivered).catch((error: unknown) => {
        delivered();
        deps.log?.(`quick reply: failed in ${request.threadId} (${why(error)})`);
        cancel(request.messageId);
      });
    },

    read(messageId: string): void {
      cancel(messageId);
    },

    routing(threadId: string): string[] {
      return [...delivering].flatMap(([messageId, deliveringIn]) => (deliveringIn === threadId ? [messageId] : []));
    },

    inLine(threadId: string): { ready: Promise<void>; done: () => void } {
      const ahead = lines.get(threadId) ?? Promise.resolve();
      let done!: () => void;
      const mine = new Promise<void>((resolve) => { done = resolve; });
      const tail = ahead.then(() => mine);
      lines.set(threadId, tail);
      void tail.then(() => { if (lines.get(threadId) === tail) lines.delete(threadId); });
      return { ready: ahead, done };
    },

    stop,

    onEvent(event: RuntimeEvent): void {
      if (event.type === "session.exited") stop(event.threadId);
      else if (event.type === "turn.started" && event.turnId) runningTurns.set(event.threadId, event.turnId);
      else if (event.type === "turn.completed") {
        if (runningTurns.get(event.threadId) === event.turnId) runningTurns.delete(event.threadId);
        for (const [messageId, left] of pending) {
          if (left.threadId !== event.threadId || left.owner === "queue" || (left.turnId && event.turnId && left.turnId !== event.turnId)) continue;
          if (left.owner === "turn") cancel(messageId);
          else left.turnEnded = true;
        }
      }
    },
  };
}

export type QuickReplies<R extends QuickReplyRequest> = ReturnType<typeof createQuickReplies<R>>;
