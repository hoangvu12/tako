import type { RuntimeEvent } from "../../packages/shared/runtime-events.ts";
import type { RoutineRetryCause } from "../../packages/shared/routines.ts";
import { failureCode, failureOf, type RoutineFailedFor, type UsageReason } from "../../packages/shared/usage-signals.ts";
import { engineFailureKind, limitResetFromWords } from "./drivers/engine-errors.ts";
import { classifyError } from "./drivers/retry.ts";
import { isRateLimitFailure, RATE_LIMIT_FIRST_WAIT_MS, rateLimitWait } from "./rate-limit-wait.ts";
import type { RoutineRun } from "./routines.ts";
import { isDiskFull } from "./sqlite-rollback.ts";
import { cutTurnNote } from "./runtime/tree.ts";
import { hostTimeZone } from "./turn-clock.ts";
import { classifyContinuable } from "./turn-continuation.ts";

export type RoutineOwnerCause = "signed_out" | "credits" | "usage_limit" | "setup";

export interface RoutineFailureFacts {
  cause?: "stalled" | "busy" | "cap" | "refused" | "dispatch";
  stopReason?: string | null;
  setup?: boolean;
  stalled?: boolean;
  limitResetsAt?: number;
  limit?: "engine" | "model" | "credits";
  backupReady?: boolean;
  partial?: boolean;
  code?: string;
  worked?: boolean;
}

export type RoutineFailureClass =
  | { kind: "retry"; cause: Exclude<RoutineRetryCause, "usage_limit"> }
  | { kind: "busy" }
  | { kind: "full_disk" }
  | { kind: "owner"; cause: RoutineOwnerCause; resetsAt?: number }
  | { kind: "final" };

export interface RoutineAlert { detail: string }

export interface RoutineOwnerNotice { botId: string; cause: RoutineOwnerCause; at: number }

export type RoutineRecovery = { queued: true; alert?: RoutineAlert } | { queued: false; error: string; alert?: RoutineAlert | null; failedFor?: RoutineFailedFor };

const RETRY_MS = 15_000;
const NOT_READY_RETRY_MS = 60_000;
const RATE_LIMIT_RETRY_MS = 60_000;
export const ROUTINE_BUSY_RECHECK_MS = 30_000;
export const ROUTINE_BUSY_WAIT_MS = 60 * 60_000;
const LIMIT_WAIT_MS = 12 * 60 * 60_000;
const AFTER_RESET_MS = 60_000;
export const LIMIT_RECHECK_MS = 15 * 60_000;
export const MAX_LIMIT_WAITS = 8;
const WEEK_MS = 7 * 24 * 60 * 60_000;
const BUSY_CODES = new Set(["thread_busy", "thread_limit", "workspace_busy", "settling"]);
const NOT_RETRIED_STOPS = new Set(["cancelled", "interrupted", "refusal", "tool_error"]);
const REFUSED_KINDS = new Set(["refused", "tool_schema", "tool_count", "session_id"]);
const OWNER_CAUSES = new Set<RoutineOwnerCause>(["signed_out", "credits", "usage_limit", "setup"]);
const NOT_READY_REASONS = new Set<UsageReason>(["unknown", "crashed", "cli_exit_early", "no_reply"]);
const NOT_READY_WORDS = /try again (?:shortly|in a moment|soon|later)|still (?:starting|loading|being)|not ready|is starting|starting up|being updated|in progress|(?:could|did) not start|didn'?t start|before it was ready|not running|exited|closed|no response|did not answer/i;

export function startsLater(failure: string): boolean {
  const engine = engineFailureKind(failure);
  return NOT_READY_WORDS.test(failure) || classifyError({ text: failure }).transient || engine === "rate_limit" || engine === "overloaded" || engine === "server";
}

const OWNER_ACTION: Record<Exclude<RoutineOwnerCause, "setup">, string> = {
  signed_out: "This bot's AI is signed out. Sign in again in Settings → Models.",
  credits: "This bot's AI account is out of credit. Add credit with the provider, or choose another AI for this bot.",
  usage_limit: "This bot's AI reached its usage limit. Its routines work again once it resets, or choose another AI for this bot now.",
};
const RETRY_WHY: Record<Exclude<RoutineRetryCause, "usage_limit">, string> = {
  stalled: "the AI stalled", restarted: "Tako restarted while it ran", rate_limited: "a rate limit", provider: "a temporary error",
  failed: "a failure",
};
const FIRST_START: Record<RoutineRetryCause, string> = {
  stalled: "stopped when its AI stalled", restarted: "was cut off when Tako restarted", rate_limited: "was stopped by a rate limit",
  provider: "failed on a temporary AI error", usage_limit: "was refused by the AI's usage limit", failed: "failed",
};

export function classifyRoutineFailure(failure: string, facts: RoutineFailureFacts = {}): RoutineFailureClass {
  if (facts.cause === "busy") return { kind: "busy" };
  if (facts.cause === "stalled" || facts.cause === "cap") return { kind: "final" };
  if (facts.stopReason && NOT_RETRIED_STOPS.has(facts.stopReason)) return { kind: "final" };
  if (isDiskFull({ message: failure })) return { kind: "full_disk" };
  if (classifyContinuable(facts.stopReason, failure) === "cap") return { kind: "final" };
  if (facts.stalled) return { kind: "retry", cause: "stalled" };
  const engine = engineFailureKind(failure);
  const { reason, transient } = classifyError({ text: failure });
  if (engine === "credits" && !facts.limit) return { kind: "owner", cause: "credits" };
  if (facts.limit || facts.limitResetsAt || facts.stopReason === "quota" || engine === "usage_limit") {
    return { kind: "owner", cause: "usage_limit", ...(facts.limitResetsAt ? { resetsAt: facts.limitResetsAt } : {}) };
  }
  if (facts.stopReason === "auth_required" || reason === "auth") return { kind: "owner", cause: "signed_out" };
  if (reason === "quota") return { kind: "owner", cause: "credits" };
  if (facts.setup || facts.stopReason === "update_required" || facts.stopReason === "setup_required") return { kind: "owner", cause: "setup" };
  if (isRateLimitFailure(failure)) return { kind: "owner", cause: "usage_limit" };
  if (engine === "overloaded" || engine === "server" || transient) return { kind: "retry", cause: "provider" };
  if (facts.cause === "dispatch" && startsLater(failure)) return { kind: "retry", cause: "provider" };
  return reason === "unknown" && facts.cause !== "refused" && facts.cause !== "dispatch" && !(engine && REFUSED_KINDS.has(engine)) ? { kind: "retry", cause: "failed" } : { kind: "final" };
}

export function dispatchRefusal(error: unknown): RoutineFailureFacts {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  if (typeof code === "string" && BUSY_CODES.has(code)) return { cause: "busy" };
  const refusedStatus = typeof status === "number" && status >= 400 && status < 500;
  if (typeof code !== "string" && !refusedStatus) return {};
  return { cause: "dispatch", code: [failureCode(code) ?? "start_refused", ...(refusedStatus ? [`http_${status}`] : [])].join(":") };
}

export function engineFacts({ setup, stalled, limitResetsAt, limit, partial, errorCode }: RuntimeEvent & { type: "runtime.error" }): RoutineFailureFacts {
  return { setup, stalled, limitResetsAt, limit, partial, ...(failureCode(errorCode?.split(":")[0]) ? { code: errorCode!.slice(0, 72) } : {}) };
}

function when(at: number): string {
  const timeZone = hostTimeZone();
  try {
    return `${new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone })} (${timeZone})`;
  } catch {
    return `${new Date(at).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
}

export function requeueOnce(run: RoutineRun, cause: RoutineRetryCause, failure: string, now: number,
  at = now + (cause === "rate_limited" ? RATE_LIMIT_RETRY_MS : RETRY_MS)): boolean {
  if (run.target !== "bot" || run.retried !== undefined) return false;
  run.status = "queued";
  run.retried = cause;
  run.retryAt = at;
  run.attention = cause === "usage_limit"
    ? `Waiting for the AI's usage limit to reset; this run starts again at ${when(at)}`
    : `Starting again shortly after ${RETRY_WHY[cause]}${cause === "restarted" ? "" : `: ${failure}`}`.slice(0, 500);
  delete run.error; delete run.errorCode; delete run.stopReason;
  return true;
}

export function requeueForLimit(run: RoutineRun, failure: string, now: number, resetsAt: number | undefined, rate = false): boolean {
  if (run.target !== "bot") return false;
  if (run.retried === undefined) {
    const at = resetsAt ? resetsAt + AFTER_RESET_MS : now + (rate ? RATE_LIMIT_FIRST_WAIT_MS : LIMIT_RECHECK_MS);
    if (!requeueOnce(run, "usage_limit", failure, now, at)) return false;
    if (!resetsAt) run.attention = `Waiting for the AI's usage limit to reset; checking again at ${when(at)}`;
    return true;
  }
  const waits = run.limitWaits ?? 0;
  if (waits >= MAX_LIMIT_WAITS) return false;
  const backoff = now + (rate ? rateLimitWait(waits + 1) : LIMIT_RECHECK_MS * Math.min(2 ** waits, 4));
  const at = Math.max(backoff, resetsAt ? resetsAt + AFTER_RESET_MS : 0);
  Object.assign(run, { status: "queued", retryAt: at, limitWaits: waits + 1,
    attention: `Still waiting for the AI's usage limit to reset; this run starts again at ${when(at)}` } satisfies Partial<RoutineRun>);
  delete run.error; delete run.errorCode; delete run.stopReason;
  return true;
}

export function silentEnd(run: Pick<RoutineRun, "target" | "output" | "retried">, stopReason: string | null | undefined, worked: boolean): "quiet" | "again" | null {
  if (stopReason !== "empty_turn" || run.target !== "bot" || run.output) return null;
  return worked || run.retried !== undefined ? "quiet" : "again";
}

export function retryNote(cause: RoutineRetryCause, progress: readonly string[] = []): string {
  if (progress.length) return `[Tako app: ${cutTurnNote(progress)}]`;
  return `[Tako app: this run's first start ${FIRST_START[cause]} before it finished. If it already did part of the work, ` +
    "check what it did (files, messages sent, anything started) so nothing is done twice; then finish the routine.]";
}

function firstNotice(notices: RoutineOwnerNotice[], botId: string, cause: RoutineOwnerCause, at: number): boolean {
  if (notices.some((notice) => notice.botId === botId && notice.cause === cause)) return false;
  notices.push({ botId, cause, at });
  return true;
}

const BUSY_WAIT = "Waiting to start: ";

export function wakeBusyWaits(runs: RoutineRun[], threadId: string, now: number): boolean {
  let woke = false;
  for (const run of runs) {
    if (run.status !== "queued" || run.threadId !== threadId || !run.attention?.startsWith(BUSY_WAIT)) continue;
    if ((run.retryAt ?? 0) > now) run.retryAt = now;
    woke = true;
  }
  return woke;
}

export function joinedChatTaken(runs: readonly RoutineRun[], run: Pick<RoutineRun, "id" | "botId">, threadId: string, chatBusy?: (botId: string, threadId: string) => boolean): boolean {
  return runs.some((other) => other.id !== run.id && other.threadId === threadId && other.status === "running") || chatBusy?.(run.botId, threadId) === true;
}

export function waitForChat(run: RoutineRun, threadId: string): true {
  Object.assign(run, { threadId, attention: `${BUSY_WAIT}this thread is already working: interrupt it first` });
  delete run.retryAt;
  return true;
}

export function recoverRun(run: RoutineRun, failure: string, facts: RoutineFailureFacts, now: number, notices: RoutineOwnerNotice[]): RoutineRecovery {
  const verdict: RoutineFailureClass = run.target === "bot" ? classifyRoutineFailure(failure, facts) : { kind: "final" };
  const again = run.retried ? `Failed after one automatic retry: ${failure}` : failure;
  Object.assign(run, facts.code ? { errorCode: facts.code } : {}, facts.stopReason ? { stopReason: facts.stopReason } : {});
  if (facts.cause === "stalled") return run.target === "bot" && requeueOnce(run, "stalled", failure, now) ? { queued: true } : { queued: false, error: again, failedFor: "stalled" };
  const notReady = facts.cause === "dispatch" && NOT_READY_REASONS.has(failureOf(failure).reason) ? { failedFor: "not_ready" as const } : {};
  if (verdict.kind === "busy") {
    run.deferredAt ??= now;
    if (now - run.deferredAt >= ROUTINE_BUSY_WAIT_MS && run.checkKey === undefined) return { queued: false, error: `Did not start: still busy after ${ROUTINE_BUSY_WAIT_MS / 60_000} minutes (${failure})` };
    run.status = "queued";
    run.retryAt = now + ROUTINE_BUSY_RECHECK_MS;
    run.attention = `${BUSY_WAIT}${failure}`.slice(0, 500);
    delete run.error; delete run.errorCode; delete run.stopReason;
    return { queued: true };
  }
  if (verdict.kind === "full_disk") {
    if (!requeueOnce(run, "failed", failure, now, now + NOT_READY_RETRY_MS)) return { queued: false, error: again };
    run.lateFromFullDisk = true;
    return { queued: true };
  }
  if (verdict.kind === "retry" && verdict.cause === "failed" && !run.output && !facts.worked && run.retried === undefined) return { queued: false, error: `${failure} (not retried: it failed before doing anything)` };
  if (verdict.kind === "retry") return requeueOnce(run, verdict.cause, failure, now, facts.cause === "dispatch" ? now + NOT_READY_RETRY_MS : undefined) ? { queued: true } : { queued: false, error: again, ...notReady };
  if (verdict.kind === "final") return { queued: false, error: again, ...notReady };
  if (verdict.cause === "usage_limit" && facts.backupReady && requeueOnce(run, "usage_limit", failure, now, now + RETRY_MS)) {
    run.attention = "Starting again on the backup AI: this bot's AI reached its usage limit";
    return { queued: true };
  }
  if (verdict.cause === "signed_out" && facts.backupReady && requeueOnce(run, "failed", failure, now, now + RETRY_MS)) {
    run.attention = "Starting again on the backup AI: this bot's AI is signed out";
    return { queued: true };
  }
  // A sign-in that just lapsed often renews on the engine's next start: one quiet retry before the owner is told.
  // An engine that says it is not signed in at all (auth_required, a setup error) is not retried: no new start signs it in.
  if (verdict.cause === "signed_out" && !facts.setup && facts.stopReason !== "auth_required" && requeueOnce(run, "provider", failure, now, now + NOT_READY_RETRY_MS)) return { queued: true };
  const named = verdict.resetsAt ?? (verdict.cause === "usage_limit" ? limitResetFromWords(failure, now) : undefined);
  const reset = named && named > now ? named : undefined;
  if (verdict.cause === "usage_limit" && isRateLimitFailure(failure)) {
    if (!requeueForLimit(run, failure, now, reset, true)) return { queued: false, error: again };
    run.attention = `Waiting for the AI's rate limit to pass; this run starts again at ${when(run.retryAt!)}`;
    return { queued: true };
  }
  const first = firstNotice(notices, run.botId, verdict.cause, now);
  const pastReset = run.retried === "usage_limit" && run.limitWaits === undefined;
  if (verdict.cause === "usage_limit" && (!reset || reset - now <= LIMIT_WAIT_MS) && requeueForLimit(run, failure, now, reset)) {
    const detail = pastReset ? `This bot's AI is still at its usage limit. This run starts again at ${when(run.retryAt!)}.`
      : first ? `This bot's AI reached its usage limit. This run starts again at ${when(run.retryAt!)}.` : undefined;
    return { queued: true, ...(detail ? { alert: { detail } } : {}) };
  }
  const action = verdict.cause === "setup" ? failure : OWNER_ACTION[verdict.cause];
  return { queued: false, error: verdict.cause === "signed_out" ? `${action} The AI said: “${failure}”` : failure, alert: first ? { detail: action } : null };
}

export function loadOwnerNotices(value: unknown): RoutineOwnerNotice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((notice) => typeof notice?.botId === "string" && OWNER_CAUSES.has(notice.cause) && Number.isFinite(notice.at)
    ? [{ botId: notice.botId, cause: notice.cause as RoutineOwnerCause, at: notice.at as number }] : []).slice(-500);
}

export function weekRuns(runs: readonly RoutineRun[], routineId: string, now: number): { ok: number; total: number } | undefined {
  let ok = 0, total = 0;
  for (const run of runs) {
    if (run.routineId !== routineId || !["completed", "failed", "missed"].includes(run.status) || (run.finishedAt ?? run.createdAt) < now - WEEK_MS) continue;
    total += 1;
    if (run.status === "completed") ok += 1;
  }
  return total ? { ok, total } : undefined;
}
