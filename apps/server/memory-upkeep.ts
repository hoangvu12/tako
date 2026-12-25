import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import { DREAM_FIRST_LOOKBACK_MS, DREAM_MIN_CONVERSATIONS, dreamPrompt, parseDream, type DreamConversation } from "./memory-dream.ts";
import { memoryDate } from "./workspace.ts";

export { dreamConversations } from "./memory-dream.ts";

export const DREAM_TIMEOUT_MS = 180_000;
export const TIDY_CHECK_MS = 10 * 60_000;

export interface UpkeepEngine {
  generateText?: (prompt: string, options?: { signal?: AbortSignal }) => Promise<string>;
}

export interface UpkeepBot {
  id: string;
  name: string;
  memoryUpkeep?: boolean;
  memoryEnabled?: boolean;
}

export function upkeepEnabled(bot: Pick<UpkeepBot, "memoryUpkeep" | "memoryEnabled"> | undefined): bot is UpkeepBot {
  return Boolean(bot) && bot!.memoryUpkeep !== false && bot!.memoryEnabled !== false;
}

export interface UpkeepDeps {
  bots: () => readonly UpkeepBot[];
  bot: (id: string) => UpkeepBot | undefined;
  engine: (botId: string) => UpkeepEngine | null;
  busy: (botId: string) => boolean;
  /** The person's chats with a bot since a time, for a dream; without it a bot cannot dream. */
  conversations?: (botId: string, since: number) => DreamConversation[];
  /** The one bot that dreams tonight, if any: its ideas go into the person's brief. */
  dreamer?: () => string | undefined;
  tidyHour: () => number;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface DreamReport {
  at: number;
  conversations: number;
  ideas: string[];
  note?: string;
}

interface BotState {
  lastDream?: DreamReport;
  dreamedTo?: number;
}

interface UpkeepState {
  bots: Record<string, BotState>;
}
function statePath(): string {
  return join(DATA_DIR, "memory-upkeep.json");
}

function loadState(): UpkeepState {
  try {
    const parsed = JSON.parse(readFileSync(statePath(), "utf8")) as UpkeepState;
    return parsed && typeof parsed.bots === "object" && parsed.bots ? { bots: parsed.bots } : { bots: {} };
  } catch {
    return { bots: {} };
  }
}

/** Answers whether the file on disk is now current; a failed write stays pending for the next flush. */
function saveState(state: UpkeepState): boolean {
  try {
    mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    writeFileAtomic(statePath(), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

async function askModel(engine: UpkeepEngine, prompt: string): Promise<string | null> {
  if (!engine.generateText) return null;
  const expiry = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException("The background model call timed out.", "TimeoutError");
      expiry.abort(error);
      reject(error);
    }, DREAM_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    const answer = await Promise.race([engine.generateText(prompt, { signal: expiry.signal }), expired]);
    return typeof answer === "string" ? answer : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** A dream's ideas are offered until the next day's dream; older ones are dropped. */
export const IDEAS_FOR_MS = 24 * 60 * 60_000;
export const NO_DREAM_ENGINE = "This bot's engine cannot make the background model call a dream uses.";

export interface MemoryUpkeep {
  forgetBot(botId: string): void;
  dream(botId: string): Promise<DreamReport>;
  writing(botId: string): boolean;
  /** The last dream's ideas while they are fresh, with how many chats it read. */
  ideas(botId: string): { ideas: string[]; conversations: number };
  status(botId: string): { lastDream?: DreamReport; modelSteps: boolean };
  tick(): Promise<void>;
  start(): void;
  stop(): void;
  pause(): void;
  resume(): void;
  idle(): Promise<void>;
}
export function createMemoryUpkeep(deps: UpkeepDeps): MemoryUpkeep {
  const now = () => deps.now?.() ?? new Date();
  const log = (line: string) => deps.log?.(line);
  const inflight = new Set<Promise<unknown>>();
  const dreaming = new Map<string, { generation: number; promise: Promise<DreamReport> }>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let first: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;
  let paused = false;
  const cancelled = (started: number) => started !== generation || paused;

  let known: UpkeepState | null = null;
  let unsaved = false;
  const open: { dirty: boolean }[] = [];

  const loaded = (): UpkeepState => (known ??= loadState());

  function flush(): void {
    if (!unsaved || !known) return;
    if (!saveState(known)) return;
    unsaved = false;
    for (const batch of open) batch.dirty = false;
  }

  /** One write for everything recorded inside `work`, however many bots it touches. */
  function batched<T>(work: () => Promise<T>): Promise<T> {
    const batch = { dirty: false };
    open.push(batch);
    const end = () => {
      const at = open.lastIndexOf(batch);
      if (at >= 0) open.splice(at, 1);
      if (batch.dirty && !open.length) flush();
    };
    let promise: Promise<T>;
    try {
      promise = work();
    } catch (error) {
      end();
      throw error;
    }
    return promise.finally(end);
  }

  const record = (botId: string, patch: BotState) => {
    if (!deps.bot(botId)) return;
    const state = loaded();
    state.bots[botId] = { ...state.bots[botId], ...patch };
    unsaved = true;
    if (!open.length) {
      flush();
      return;
    }
    for (const batch of open) batch.dirty = true;
  };

  const track = <T>(promise: Promise<T>): Promise<T> => {
    inflight.add(promise);
    void promise.finally(() => inflight.delete(promise)).catch(() => undefined);
    return promise;
  };

  /** Reads the chats since the last dream that answered; the first one looks back a week. */
  function dreamSince(botId: string, at: number): number {
    return loaded().bots[botId]?.dreamedTo ?? at - DREAM_FIRST_LOOKBACK_MS;
  }


  async function runDream(botId: string): Promise<DreamReport> {
    const started = generation;
    const bot = deps.bot(botId);
    const at = now().getTime();
    const report = (note: string, conversations = 0): DreamReport => ({ at, conversations, ideas: [], note });
    if (cancelled(started) || !upkeepEnabled(bot)) return report("Memory upkeep is off or paused, so nothing was read.");
    if (!deps.conversations) return report("Dreaming is not available here.");
    const engine = deps.engine(botId);
    if (!engine?.generateText) {
      const off = report(NO_DREAM_ENGINE);
      record(botId, { lastDream: off });
      return off;
    }
    const conversations = deps.conversations(botId, dreamSince(botId, at));
    if (conversations.length < DREAM_MIN_CONVERSATIONS) {
      const few = report(`A dream needs at least ${DREAM_MIN_CONVERSATIONS} chats where you wrote since the last one; there ${conversations.length === 1 ? "is 1" : `are ${conversations.length}`}.`, conversations.length);
      record(botId, { lastDream: few });
      return few;
    }
    const answer = await askModel(engine, dreamPrompt({ botName: bot.name, today: memoryDate(now()), conversations }));
    if (cancelled(started) || !upkeepEnabled(deps.bot(botId))) return report("Memory upkeep was stopped, switched off or paused during the dream.", conversations.length);
    if (answer === null) {
      const late = report("The dream did not answer in time.", conversations.length);
      record(botId, { lastDream: late });
      return late;
    }
    const done: DreamReport = { at, conversations: conversations.length, ideas: parseDream(answer, conversations.length).map((idea) => idea.text) };
    record(botId, { lastDream: done, dreamedTo: at });
    log(`memory upkeep: ${bot.name} (${botId}) dreamt over ${conversations.length} chats: ${done.ideas.length} idea(s)`);
    return done;
  }

  function dream(botId: string): Promise<DreamReport> {
    const started = generation;
    const running = dreaming.get(botId);
    if (running?.generation === started) return running.promise;
    const promise = track(batched(() => runDream(botId))).finally(() => {
      if (dreaming.get(botId)?.promise === promise) dreaming.delete(botId);
    });
    dreaming.set(botId, { generation: started, promise });
    return promise;
  }

  const afterHour = () => now().getHours() >= deps.tidyHour();
  const doneToday = (at: number | undefined) => at !== undefined && memoryDate(new Date(at)) >= memoryDate(now());

  function dreamDue(botId: string): boolean {
    const saved = loaded().bots[botId];
    if (deps.dreamer?.() !== botId || !deps.conversations || !afterHour() || doneToday(saved?.lastDream?.at)) return false;
    return deps.conversations(botId, dreamSince(botId, now().getTime())).length >= DREAM_MIN_CONVERSATIONS;
  }


  async function tick(): Promise<void> {
    const started = generation;
    if (cancelled(started)) return;
    await batched(async () => {
      for (const bot of deps.bots()) {
        if (cancelled(started)) return;
        if (!upkeepEnabled(bot) || deps.busy(bot.id)) continue;
        try {
          if (!dreamDue(bot.id)) continue;
          await dream(bot.id);
        } catch (error) {
          log(`memory upkeep: dream failed for ${bot.id}: ${(error as Error).message}`);
        }
      }
    });
  }

  return {
    forgetBot(botId) {
      const state = loaded();
      if (!state.bots[botId]) return;
      delete state.bots[botId];
      unsaved = true;
      flush();
    },
    dream,
    writing: (botId) => dreaming.has(botId),
    ideas(botId) {
      const last = loaded().bots[botId]?.lastDream;
      return last && now().getTime() - last.at < IDEAS_FOR_MS ? { ideas: last.ideas, conversations: last.conversations } : { ideas: [], conversations: 0 };
    },
    status(botId) {
      const { lastDream } = loaded().bots[botId] ?? {};
      return { ...(lastDream ? { lastDream } : {}), modelSteps: Boolean(deps.engine(botId)?.generateText) };
    },
    tick,
    start() {
      if (timer) return;
      const started = ++generation;
      const scheduledTick = () => { if (started === generation) void tick(); };
      timer = setInterval(scheduledTick, TIDY_CHECK_MS);
      timer.unref?.();
      first = setTimeout(scheduledTick, 60_000);
      first.unref?.();
    },
    stop() {
      generation++;
      if (timer) clearInterval(timer);
      timer = null;
      if (first) clearTimeout(first);
      first = null;
      flush();
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    async idle() {
      while (inflight.size) await Promise.allSettled(inflight);
    },
  };
}
