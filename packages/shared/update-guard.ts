import { runOutcome, type RunFailure, type UsageReason } from "./usage-signals.ts";

export const RELEASE_VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-nightly\.(\d+))?$/;
const AFTER_EVERY_NIGHTLY = Infinity;

export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const parts = (value: string | null | undefined) => (value ? RELEASE_VERSION.exec(value)?.slice(1).map(part => (part === undefined ? AFTER_EVERY_NIGHTLY : Number(part))) ?? null : null);
  const left = parts(a), right = parts(b);
  if (!left || !right) return left ? 1 : right ? -1 : 0;
  for (let at = 0; at < 4; at += 1) if (left[at] !== right[at]) return left[at]! < right[at]! ? -1 : 1;
  return 0;
}

/** why a routine run failed that no version owns: its bot ended it as failed (trigger action=fail: a site refused it, an
 *  input was missing), nobody answered its question, it never started (missed, held), or the person's own AI account
 *  turned it away (a usage limit, a sign-in) */
const TASK_REASONS: ReadonlySet<UsageReason> = new Set(["bot_failed", "unanswered", "missed", "held", "rate_limit", "quota", "auth"]);
const MISSING_TARGET: ReadonlySet<string> = new Set(["The assigned bot no longer exists"]);
/** a failed routine run the version on trial does not own (taskFailure's reasons, or its bot was deleted) */
export function taskFailure(run: RunFailure): boolean {
  if (run.status === "completed") return false;
  if (run.error && MISSING_TARGET.has(run.error)) return true;
  const { reason } = runOutcome(run);
  return reason !== undefined && TASK_REASONS.has(reason);
}
