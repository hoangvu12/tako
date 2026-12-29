import { readFileSync } from "node:fs";

import { writeFileAtomic } from "../atomic.ts";
import { batchNote } from "./batch-continue.ts";
import { counts, type Checklist } from "../batch-checklist.ts";
import { quoteInNote } from "../peer-provenance.ts";
import { RESUME_CAUSE, RESUME_OPENS } from "../limit-resume.ts";
import { RATE_LIMIT_FIRST_WAIT_MS } from "../rate-limit-wait.ts";
import type { RuntimeEvent, TextGenerationOptions } from "../contracts.ts";
import { classifyError } from "../drivers/retry.ts";
import type { LimitHoldState } from "../../../packages/shared/wire.ts";
import { translatedLine, type AppLine } from "./app-line.ts";

export const AFTER_RESET_MS = 30_000;
export const UNKNOWN_RESET_RECHECK_MS = 15 * 60_000;
export const MAX_RESUMES = 3;
export const MAX_RATE_RESUMES = 24;
export const RATE_SPREAD_MAX_MS = 30_000;
/** A weekly window plus a day: past this nothing the engine said is still worth waiting for. */
export const MAX_HOLD_MS = 8 * 24 * 60 * 60_000;
const BUSY_RECHECK_MS = 60_000;
export const PROBE_RECHECK_MS = 2 * 60_000;
export const OPEN_RECHECK_MS = 60_000;
export const AFTER_START_MS = 30_000;
/** setTimeout's delay is a signed 32-bit number; a longer wait is armed in steps. */
const MAX_TIMER_MS = 2_147_000_000;
/** Node's timers stand still while the computer sleeps, so a wait looks at the clock at least this often. */
export const CLOCK_CHECK_MS = 60_000;
const CLAIM_MS = 15_000;
const REQUEST_QUOTE_MAX = 1_500;

export interface HeldTurn {
  botId: string;
  threadId: string;
  engine: string;
  engineName: string;
  resetsAt: number | null;
  wakeAt: number;
  since: number;
  resumes: number;
  resuming?: boolean;
  request?: string;
  rate?: boolean;
  checks?: number;
  checkedAt?: number;
  checking?: boolean;
}

export interface HoldInput {
  botId: string;
  threadId: string;
  engine: string;
  engineName: string;
  resetsAt?: number | null;
  request?: string;
}

export interface LimitHoldDeps {
  file?: string;
  now?: () => number;
  after?: (ms: number, run: () => void) => { cancel(): void };
  blockedUntil(engine: string): number | null;
  resetAt(engine: string): number | null;
  rateLimited?(engine: string): boolean;
  random?: () => number;
  refreshUsage(): Promise<void>;
  canProbe?(engine: string): boolean;
  usageUnreadable?(engine: string): boolean;
  probe?(turn: Readonly<HeldTurn>): Promise<boolean | null>;
  release?(engine: string): void;
  threadEngine(botId: string, threadId: string): string | undefined;
  busy(botId: string, threadId: string): boolean;
  archived?(botId: string): boolean;
  checklist?(botId: string, threadId: string): Checklist | null;
  resume(turn: Readonly<HeldTurn>, note: string): Promise<unknown>;
  line(threadId: string, line: AppLine): void;
  paused(threadId: string, state: LimitHoldState): void;
  waitEnded?(threadId: string): void;
  language?(threadId: string): string | undefined;
}

const WAITING_SCOPES: ReadonlySet<string> = new Set(["engine", "model"]);

export function refusedStartWaits(scope: string | undefined, turn: { person: boolean; resuming: boolean }): boolean {
  return scope !== undefined && WAITING_SCOPES.has(scope) && (turn.person || turn.resuming);
}

export function resumeNote(held: Pick<HeldTurn, "engineName" | "request">, list: Checklist | null, cause: string = RESUME_CAUSE): string {
  const asked = held.request ? ` The person's request was: "${quoteInNote(held.request, REQUEST_QUOTE_MAX)}".` : "";
  const base = `${RESUME_OPENS}${held.engineName}${cause}${asked} ` +
    "Read the conversation, pick up exactly where you left off and finish that request; do not redo anything already done or tell them again what you already told them. This adds no approval for anything else.]";
  return list && counts(list).open > 0 ? `${base}\n${batchNote(list)}` : base;
}

const PROBE_TIMEOUT_MS = 30_000;

export async function probeEngine(generate: ((prompt: string, options?: TextGenerationOptions) => Promise<string>) | undefined, model: string | undefined): Promise<boolean | null> {
  if (!generate) return null;
  try {
    await generate("Reply with the single word OK.", { ...(model ? { model } : {}), timeoutMs: PROBE_TIMEOUT_MS, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    return true;
  } catch (error) {
    const reason = classifyError(error instanceof Error ? error : { text: String(error) }).reason;
    return reason === "quota" || reason === "rate_limited" ? false : null;
  }
}

function savedTurn(value: unknown): HeldTurn | null {
  const row = value as Partial<HeldTurn> | null;
  const text = (field: unknown) => typeof field === "string" && field.length > 0 && field.length <= 500;
  if (!row || !text(row.botId) || !text(row.threadId) || !text(row.engine) || typeof row.engineName !== "string") return null;
  if (!Number.isFinite(row.wakeAt) || !Number.isFinite(row.since) || !Number.isInteger(row.resumes)) return null;
  const resetsAt = typeof row.resetsAt === "number" && Number.isFinite(row.resetsAt) ? row.resetsAt : null;
  return {
    botId: row.botId!, threadId: row.threadId!, engine: row.engine!, engineName: row.engineName.slice(0, 80), resetsAt, wakeAt: row.wakeAt!,
    since: row.since!, resumes: Math.max(0, Math.min(row.resumes!, row.rate === true ? MAX_RATE_RESUMES : MAX_RESUMES)), ...(typeof row.request === "string" ? { request: row.request.slice(0, 4_000) } : {}),
    ...(row.rate === true ? { rate: true } : {}),
  };
}

/** Runs `run` once the wall clock reaches `ms` from now, looking at it every CLOCK_CHECK_MS: a reset that passed while
 * the computer slept (lid shut overnight) is caught within a minute of waking, not hours after. */
export function wallClockTimer(ms: number, run: () => void, now: () => number = Date.now): { cancel(): void } {
  const due = now() + ms;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (left: number) => { timer = setTimeout(check, Math.min(Math.max(0, left), CLOCK_CHECK_MS)); timer.unref?.(); };
  const check = () => {
    const left = due - now();
    if (left <= 0) { timer = undefined; run(); return; }
    arm(left);
  };
  arm(ms);
  return { cancel: () => { if (timer) clearTimeout(timer); timer = undefined; } };
}

const maxResumes = (turn: Pick<HeldTurn, "rate">) => turn.rate ? MAX_RATE_RESUMES : MAX_RESUMES;

export function createLimitHold(deps: LimitHoldDeps) {
  const now = deps.now ?? Date.now;
  const after = deps.after ?? ((ms: number, run: () => void) => wallClockTimer(ms, run));
  const turns = new Map<string, HeldTurn>();
  const timers = new Map<string, { cancel(): void }>();
  let started = false;
  let loaded = false;

  const stillLimited = (threadId: string, engine: string) =>
    deps.line(threadId, translatedLine({ kind: "ai", state: "still-limited", name: engine }, deps.language?.(threadId), "server.limitHold.gaveUp", { engine }));

  const save = (): void => {
    if (!deps.file) return;
    try {
      writeFileAtomic(deps.file, JSON.stringify([...turns.values()].map(({ resuming: _resuming, checks: _checks, checkedAt: _checkedAt, checking: _checking, ...turn }) => turn)), { mode: 0o600 });
    } catch (error) {
      console.error(`limit hold: could not save: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const disarm = (threadId: string): void => {
    timers.get(threadId)?.cancel();
    timers.delete(threadId);
  };

  const arm = (turn: HeldTurn): void => {
    disarm(turn.threadId);
    if (!started) return;
    const wait = Math.max(0, turn.wakeAt - now());
    timers.set(turn.threadId, after(Math.min(wait, MAX_TIMER_MS), () => {
      timers.delete(turn.threadId);
      if (turns.get(turn.threadId) !== turn) return;
      if (turn.wakeAt > now()) arm(turn);
      else void wake(turn);
    }));
  };

  const drop = (threadId: string): HeldTurn | undefined => {
    const turn = turns.get(threadId);
    if (!turn) return undefined;
    turns.delete(threadId);
    disarm(threadId);
    save();
    if (!turn.resuming) deps.waitEnded?.(threadId);
    return turn;
  };

  const probes = (engine: string) => Boolean(deps.probe && deps.canProbe?.(engine));
  const probed = (turn: Pick<HeldTurn, "engine" | "resetsAt">) => probes(turn.engine) && (turn.resetsAt === null || deps.usageUnreadable?.(turn.engine) === true);
  const wakeFor = (resetsAt: number | null, at: number, turn?: Pick<HeldTurn, "engine" | "checks">) => {
    const probeWake = turn && probed({ engine: turn.engine, resetsAt }) ? at + Math.min(UNKNOWN_RESET_RECHECK_MS, PROBE_RECHECK_MS * 2 ** (turn.checks ?? 0)) : undefined;
    if (resetsAt !== null && resetsAt > at) return probeWake !== undefined ? Math.min(probeWake, resetsAt + AFTER_RESET_MS) : resetsAt + AFTER_RESET_MS;
    return probeWake ?? at + UNKNOWN_RESET_RECHECK_MS;
  };

  const random = deps.random ?? Math.random;
  const spread = (turn: HeldTurn, at: number): void => {
    if (turn.rate) turn.wakeAt += Math.round(random() * Math.min(RATE_SPREAD_MAX_MS, Math.max(0, turn.wakeAt - at) / 5));
  };

  const pausedLine = (turn: HeldTurn) => deps.paused(turn.threadId, turn.resetsAt !== null ? { resetsAt: turn.resetsAt } : {});

  const wake = async (turn: HeldTurn): Promise<void> => {
    if (deps.archived?.(turn.botId)) return;
    const at = now();
    if (deps.threadEngine(turn.botId, turn.threadId) !== turn.engine) { drop(turn.threadId); return; }
    if (at - turn.since > MAX_HOLD_MS || turn.resumes >= maxResumes(turn)) {
      drop(turn.threadId);
      stillLimited(turn.threadId, turn.engineName);
      return;
    }
    const probing = probed(turn);
    if (turn.resetsAt === null && !probing) {
      await deps.refreshUsage().catch(() => undefined);
      if (turns.get(turn.threadId) !== turn) return;
    }
    let blocked = deps.blockedUntil(turn.engine);
    if (probing && blocked !== null && blocked > now()) {
      turn.checking = true;
      const works = await deps.probe!(turn).catch(() => null);
      turn.checking = false;
      turn.checkedAt = now();
      if (turns.get(turn.threadId) !== turn) return;
      if (works) {
        deps.release?.(turn.engine);
        blocked = deps.blockedUntil(turn.engine);
      } else turn.checks = (turn.checks ?? 0) + 1;
    }
    if (blocked !== null && blocked > now()) {
      const known = deps.resetAt(turn.engine);
      const resetsAt = known !== null && known > now() ? known : null;
      const learned = turn.resetsAt === null && resetsAt !== null;
      Object.assign(turn, { resetsAt: resetsAt ?? turn.resetsAt, wakeAt: wakeFor(resetsAt, now(), turn) });
      if (turn.resetsAt !== null && turn.resetsAt <= now()) turn.resetsAt = null;
      spread(turn, now());
      save();
      arm(turn);
      if (learned) pausedLine(turn);
      return;
    }
    if (deps.busy(turn.botId, turn.threadId)) {
      turn.wakeAt = now() + BUSY_RECHECK_MS;
      save();
      arm(turn);
      return;
    }
    if (deps.archived?.(turn.botId)) return;
    turn.resuming = true;
    deps.waitEnded?.(turn.threadId);
    turn.resumes += 1;
    save();
    try {
      await deps.resume(turn, resumeNote(turn, deps.checklist?.(turn.botId, turn.threadId) ?? null));
    } catch (error) {
      if (turns.get(turn.threadId) !== turn) return;
      drop(turn.threadId);
      deps.line(turn.threadId, translatedLine({ kind: "ai", state: "cannot-continue" }, deps.language?.(turn.threadId), "server.limitHold.couldNotResume"));
      console.warn(`limit hold: could not resume ${turn.threadId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const load = (): void => {
    if (loaded || !deps.file) return;
    loaded = true;
    let saved: unknown;
    try { saved = JSON.parse(readFileSync(deps.file, "utf8")); } catch { saved = []; }
    for (const row of Array.isArray(saved) ? saved : []) {
      const turn = savedTurn(row);
      if (turn && !turns.has(turn.threadId) && (now() - turn.since <= MAX_HOLD_MS || deps.archived?.(turn.botId))) turns.set(turn.threadId, turn);
    }
  };

  return {
    hold(input: HoldInput): HeldTurn | null {
      const at = now();
      const resetsAt = input.resetsAt && input.resetsAt > at ? input.resetsAt : null;
      const rate = deps.rateLimited?.(input.engine) === true;
      const known = turns.get(input.threadId);
      if (known?.resuming) {
        known.resuming = false;
        known.rate = known.rate === true || rate;
        if (known.resumes >= maxResumes(known)) {
          drop(input.threadId);
          stillLimited(input.threadId, known.engineName);
          return null;
        }
        const backoff = at + (rate ? RATE_LIMIT_FIRST_WAIT_MS : UNKNOWN_RESET_RECHECK_MS * 2 ** (known.resumes - 1));
        Object.assign(known, { resetsAt, wakeAt: Math.max(backoff, resetsAt !== null ? resetsAt + AFTER_RESET_MS : 0) });
        spread(known, at);
        save();
        arm(known);
        deps.paused(input.threadId, { retryAt: known.wakeAt, ...(resetsAt !== null ? { resetsAt } : {}) });
        return known;
      }
      if (known && known.engine === input.engine) {
        const before = known.resetsAt;
        Object.assign(known, { resetsAt: resetsAt ?? known.resetsAt, wakeAt: wakeFor(resetsAt ?? known.resetsAt, at, known), rate, ...(input.request ? { request: input.request } : {}) });
        spread(known, at);
        save();
        arm(known);
        if (before !== known.resetsAt) pausedLine(known);
        return known;
      }
      const turn: HeldTurn = {
        botId: input.botId, threadId: input.threadId, engine: input.engine, engineName: input.engineName, resetsAt, wakeAt: wakeFor(resetsAt, at, input), since: at, resumes: 0,
        ...(input.request ? { request: input.request } : {}), ...(rate ? { rate: true } : {}),
      };
      spread(turn, at);
      disarm(input.threadId);
      turns.set(input.threadId, turn);
      save();
      arm(turn);
      pausedLine(turn);
      return turn;
    },

    soonestWake(): number | undefined {
      const due = [...turns.values()].filter((turn) => !turn.resuming && !deps.archived?.(turn.botId)).map((turn) => turn.wakeAt);
      return due.length ? Math.min(...due) : undefined;
    },

    cancel(threadId: string): boolean {
      return Boolean(drop(threadId));
    },

    checkNow(threadId: string): boolean {
      const turn = turns.get(threadId);
      if (!turn || turn.resuming || turn.checking || !probed(turn)) return false;
      if (turn.checkedAt !== undefined && now() - turn.checkedAt < OPEN_RECHECK_MS) return false;
      turn.wakeAt = now();
      arm(turn);
      return true;
    },

    resuming(threadId: string): boolean {
      return turns.get(threadId)?.resuming === true;
    },

    held(threadId: string): HeldTurn | undefined {
      const turn = turns.get(threadId);
      return turn && !turn.resuming ? { ...turn } : undefined;
    },

    waitingOf(botId: string): HeldTurn[] {
      load();
      return [...turns.values()].filter((turn) => turn.botId === botId && !turn.resuming).map((turn) => ({ ...turn }));
    },

    adopt(rows: readonly unknown[], endedElsewhere: readonly string[]): void {
      load();
      for (const threadId of endedElsewhere) deps.waitEnded?.(threadId);
      for (const row of rows) {
        const turn = savedTurn(row);
        if (!turn) continue;
        turn.wakeAt = Math.max(turn.wakeAt, now() + AFTER_START_MS);
        turns.set(turn.threadId, turn);
        arm(turn);
      }
      save();
    },

    resumeAfterArchive(botId: string): void {
      load();
      for (const turn of turns.values()) {
        if (turn.botId !== botId || turn.resuming) continue;
        turn.since = now();
        arm(turn);
      }
      save();
    },

    forgetBot(botId: string): void {
      load();
      for (const turn of turns.values()) if (turn.botId === botId) drop(turn.threadId);
    },

    list(): HeldTurn[] {
      return [...turns.values()].map((turn) => ({ ...turn }));
    },

    onEvent(event: RuntimeEvent): void {
      if (event.type !== "turn.completed" && event.type !== "session.exited") return;
      const turn = turns.get(event.threadId);
      if (!turn?.resuming) return;
      if (event.type === "turn.completed" && event.ok) { drop(event.threadId); return; }
      after(CLAIM_MS, () => { if (turns.get(event.threadId) === turn && turn.resuming) drop(event.threadId); });
    },

    start(): void {
      if (started) return;
      started = true;
      load();
      for (const turn of turns.values()) {
        turn.wakeAt = Math.max(turn.wakeAt, now() + AFTER_START_MS);
        arm(turn);
      }
    },

    stop(): void {
      started = false;
      for (const threadId of timers.keys()) disarm(threadId);
    },
  };
}

export type LimitHold = ReturnType<typeof createLimitHold>;
