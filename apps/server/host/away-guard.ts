import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import { startDueTimer, type DueTimer } from "../due-timer.ts";
import { buildNotification, type Notification } from "../notify.ts";
import type { RoutineManager } from "../routines.ts";
import { serverLine } from "../server-lines.ts";
import type { BotRecord, Store } from "../store.ts";

const DAY = 24 * 60 * 60_000;
export const ASK_AFTER_MS = 7 * DAY;
export const PAUSE_AFTER_MS = 3 * DAY;
export const STARTUP_GRACE_MS = 10 * 60_000;
const SEEN_SAVED_EVERY_MS = 60 * 60_000;
const ASK = "away-ask-", BACK = "away-back-";

const at = z.number().int().nonnegative();
const State = z.object({ seenAt: at, askedAt: at.optional(), pausedAt: at.optional(), neverAsk: z.literal(true).optional() });

export interface AwayGuardDeps {
  file: string;
  store: Pick<Store, "appendMessage" | "messagesFor" | "patchMessage" | "patchTask">;
  routines(): Pick<RoutineManager, "listRoutines" | "pauseAll" | "endAway"> | null;
  mainBot(): BotRecord | null;
  mainThread(botId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  notify(notification: Notification | null): void;
  language(threadId: string): string | undefined;
  now?: () => number;
}

export function createAwayGuard(deps: AwayGuardDeps) {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  let state: z.infer<typeof State> = { seenAt: startedAt };
  try { state = State.parse(JSON.parse(readFileSync(deps.file, "utf8"))); } catch {}
  let savedSeenAt = 0;
  let timer: DueTimer | undefined;
  const save = () => {
    savedSeenAt = state.seenAt;
    try { writeFileAtomic(deps.file, JSON.stringify(state), { mode: 0o600 }); } catch (error) { console.warn(`away: could not save ${deps.file}: ${error instanceof Error ? error.message : String(error)}`); }
    timer?.poke();
  };

  const place = (): { bot: BotRecord; threadId: string } | null => {
    const bot = deps.mainBot(), threadId = bot && deps.mainThread(bot.id);
    return bot && threadId ? { bot, threadId } : null;
  };
  const anyOn = () => deps.routines()?.listRoutines().some((routine) => routine.enabled) === true;

  function card({ bot, threadId }: { bot: BotRecord; threadId: string }, kind: typeof ASK | typeof BACK): string {
    const line = (key: Parameters<typeof serverLine>[1]) => serverLine(deps.language(threadId), key);
    const [title, subtitle, options] = kind === ASK
      ? [line("server.away.ask"), line("server.away.askWhy"), [line("server.away.keep"), line("server.away.pause"), line("server.away.never")]]
      : [line("server.away.back"), line("server.away.backWhy"), [line("server.away.resume"), line("server.away.leave")]];
    store.appendMessage(threadId, { role: "bot", kind: "options", card: { title, subtitle, options, fixedOptions: true, requestType: "question", requestId: `${kind}${randomUUID()}` } });
    store.patchTask(bot.id, threadId, { unread: true });
    return subtitle;
  }

  function closeOpen(threadId: string): void {
    for (const message of store.messagesFor(threadId)) {
      if ((message.card?.requestId?.startsWith(ASK) || message.card?.requestId?.startsWith(BACK)) && !message.card.answered) store.patchMessage(threadId, message.id, { card: { ...message.card, answered: "unavailable", dismissed: true } });
    }
  }

  function due(): number | null {
    if (state.neverAsk || state.pausedAt !== undefined || !anyOn()) return null;
    return Math.max(startedAt + STARTUP_GRACE_MS, state.askedAt === undefined ? state.seenAt + ASK_AFTER_MS : state.askedAt + PAUSE_AFTER_MS);
  }

  function tick(): void {
    const dueAt = due(), to = place();
    if (dueAt === null || now() < dueAt || !to || deps.busy(to.bot.id, to.threadId)) return;
    closeOpen(to.threadId);
    if (state.askedAt === undefined) {
      state.askedAt = now();
      deps.notify(buildNotification("question", to.bot, to.threadId, card(to, ASK), { avatarUrl: to.bot.avatarUrl }));
    } else {
      state.pausedAt = now();
      deps.routines()?.pauseAll("away");
      const text = serverLine(deps.language(to.threadId), "server.away.paused");
      store.appendMessage(to.threadId, { role: "bot", kind: "text", text });
      store.patchTask(to.bot.id, to.threadId, { unread: true });
      deps.notify(buildNotification("done", to.bot, to.threadId, text, { avatarUrl: to.bot.avatarUrl }));
    }
    save();
  }

  return {
    start(): void { save(); timer = startDueTimer({ run: tick, next: due, now }); },
    stop(): void { timer?.stop(); },
    tick,

    seen(): void {
      state.seenAt = now();
      const wasAsked = state.askedAt !== undefined, wasPaused = state.pausedAt !== undefined;
      delete state.askedAt;
      delete state.pausedAt;
      const to = wasPaused ? place() : null;
      if (to && deps.routines()?.listRoutines().some((routine) => routine.pausedAway)) card(to, BACK);
      if (wasAsked || wasPaused || state.seenAt - savedSeenAt >= SEEN_SAVED_EVERY_MS) save();
    },

    resolve(threadId: string, requestId: string, message: unknown): { status: number; body: { ok: true } | { error: string } } | null {
      if (!requestId.startsWith(ASK) && !requestId.startsWith(BACK)) return null;
      const row = store.messagesFor(threadId).find((candidate) => candidate.card?.requestId === requestId);
      if (!row?.card || row.card.answered) return { status: 409, body: { error: "This question has closed." } };
      const choice = row.card.options.findIndex((option) => option === message);
      if (choice < 0) return { status: 400, body: { error: "Pick one of the options." } };
      store.patchMessage(threadId, row.id, { card: { ...row.card, answered: "answer", answeredText: row.card.options[choice] } });
      if (requestId.startsWith(BACK)) deps.routines()?.endAway(choice === 0 ? "resume" : "leave");
      else if (choice === 1) deps.routines()?.pauseAll("asked");
      else if (choice === 2) state.neverAsk = true;
      Object.assign(state, { seenAt: now(), askedAt: undefined });
      save();
      return { status: 200, body: { ok: true } };
    },
  };
}
