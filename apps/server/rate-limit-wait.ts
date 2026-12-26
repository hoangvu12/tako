import type { RuntimeEvent } from "../../packages/shared/runtime-events.ts";
import { engineFailureKind, limitResetFromWords } from "./drivers/engine-errors.ts";
import { classifyError } from "./drivers/retry.ts";

export const RATE_LIMIT_FIRST_WAIT_MS = 60_000;
export const RATE_LIMIT_MAX_WAIT_MS = 15 * 60_000;
const STREAK_FORGET_MS = 60 * 60_000;

export function isRateLimitFailure(text: string): boolean {
  if (!text) return false;
  const kind = engineFailureKind(text);
  return kind !== "credits" && kind !== "usage_limit" && classifyError({ text }).reason === "rate_limited";
}

export function rateLimitWait(streak: number): number {
  return Math.min(RATE_LIMIT_MAX_WAIT_MS, RATE_LIMIT_FIRST_WAIT_MS * 2 ** Math.max(0, Math.min(streak, 16)));
}

type ErrorEvent = Extract<RuntimeEvent, { type: "runtime.error" }>;

const WAIT_CHECK_MS = 1_000;

export function createRateLimitWaits(options: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref?.(); }));
  const engines = new Map<string, { streak: number; until: number; at: number }>();

  const timed = (event: ErrorEvent): boolean =>
    !event.partial && !event.setup && (event.limit === undefined || event.limit === "engine") && isRateLimitFailure(event.message);

  const until = (engine: string): number | null => {
    const entry = engines.get(engine);
    return entry && entry.until > now() ? entry.until : null;
  };

  return {
    mark(engine: string | undefined, event: RuntimeEvent): RuntimeEvent {
      if (!engine) return event;
      if (event.type === "turn.completed" && event.ok) {
        engines.delete(engine);
        return event;
      }
      if (event.type !== "runtime.error" || !timed(event)) return event;
      const at = now();
      const named = event.limitResetsAt !== undefined && event.limitResetsAt > at ? event.limitResetsAt : limitResetFromWords(event.message, at);
      const before = engines.get(engine);
      if (before && at < before.until) {
        before.until = Math.max(before.until, named ?? 0);
        before.at = at;
        return { ...event, limit: "engine", limitResetsAt: before.until };
      }
      const streak = before && at - before.at < STREAK_FORGET_MS ? before.streak + 1 : 0;
      const next = named ?? at + rateLimitWait(streak);
      engines.set(engine, { streak, until: next, at });
      return { ...event, limit: "engine", limitResetsAt: next };
    },

    until,

    release(engine: string): void {
      const entry = engines.get(engine);
      if (entry && entry.until > now()) entry.until = now();
    },

    stretchEnd(engine: string): number | null {
      const entry = engines.get(engine);
      return entry && now() - entry.at < STREAK_FORGET_MS ? Math.max(entry.until, entry.at) + STREAK_FORGET_MS : null;
    },

    async waitOut(engine: string, wanted: () => boolean): Promise<boolean> {
      for (let left = until(engine); left !== null; left = until(engine)) {
        if (!wanted()) return false;
        await sleep(Math.min(WAIT_CHECK_MS, Math.max(1, left - now())));
      }
      return wanted();
    },
  };
}

export type RateLimitWaits = ReturnType<typeof createRateLimitWaits>;
