// Anthropic's 1-hour prompt cache expires an hour after the start of the request that last wrote or read it.
import { IDLE_COMPACT_MIN_TOKENS } from "../../packages/shared/compaction.ts";

export const COMPACT_LEAD_MS = 2 * 60_000;
const HOUR_TTL_SECONDS = 60 * 60;

export interface IdleFacts {
  settingOn: boolean;
  threadChoice: boolean | undefined;
  compactable: boolean;
  claude: boolean;
  archived: boolean;
  contextTokens: number | undefined;
  busy: boolean;
  awaitingAnswer: boolean;
  backgroundRunning: boolean;
  queued: boolean;
}

export type IdleSkip = "off" | "not-claude" | "subagent" | "archived" | "small" | "busy" | "question" | "background" | "queued" | "expired";

export function idleSkip(facts: IdleFacts, cacheExpired: boolean): IdleSkip | null {
  if (!(facts.threadChoice ?? facts.settingOn)) return "off";
  if (!facts.claude) return "not-claude";
  if (!facts.compactable) return "subagent";
  if (facts.archived) return "archived";
  if ((facts.contextTokens ?? 0) < IDLE_COMPACT_MIN_TOKENS) return "small";
  if (facts.busy) return "busy";
  if (facts.awaitingAnswer) return "question";
  if (facts.backgroundRunning) return "background";
  if (facts.queued) return "queued";
  if (cacheExpired) return "expired";
  return null;
}

interface Clock {
  requestStartedAt?: number;
  ttlSeconds?: number;
  contextTokens?: number;
  compacting?: boolean;
}

export interface IdleCompactionDeps {
  now(): number;
  after(ms: number, fire: () => void): { cancel(): void };
  facts(threadId: string): IdleFacts | null;
  compact(threadId: string): void;
  fireAfterRequestStartMs?: number;
}

export function createIdleCompaction(deps: IdleCompactionDeps) {
  const clocks = new Map<string, Clock>();
  const armed = new Map<string, { cancel(): void }>();

  const disarm = (threadId: string) => {
    armed.get(threadId)?.cancel();
    armed.delete(threadId);
  };
  const expiresAt = (clock: Clock | undefined): number | undefined =>
    clock?.requestStartedAt !== undefined && clock.ttlSeconds !== undefined ? clock.requestStartedAt + clock.ttlSeconds * 1000 : undefined;
  const fireAt = (clock: Clock | undefined): number | undefined => {
    if (deps.fireAfterRequestStartMs !== undefined && clock?.requestStartedAt !== undefined) return clock.requestStartedAt + deps.fireAfterRequestStartMs;
    const expiry = expiresAt(clock);
    return expiry !== undefined && (clock?.ttlSeconds ?? 0) >= HOUR_TTL_SECONDS ? expiry - COMPACT_LEAD_MS : undefined;
  };
  const armsAt = (threadId: string): number | undefined => {
    const facts = deps.facts(threadId), clock = clocks.get(threadId), expiry = expiresAt(clock), at = fireAt(clock);
    if (!facts || clock?.compacting || at === undefined || expiry === undefined || deps.now() >= expiry) return undefined;
    return idleSkip({ ...facts, contextTokens: clock?.contextTokens ?? facts.contextTokens, busy: false, awaitingAnswer: false, backgroundRunning: false, queued: false }, false) ? undefined : at;
  };
  const fire = (threadId: string) => {
    armed.delete(threadId);
    const facts = deps.facts(threadId), expiry = expiresAt(clocks.get(threadId));
    if (!facts || expiry === undefined || idleSkip(facts, deps.now() >= expiry)) return;
    deps.compact(threadId);
  };

  return {
    usage(threadId: string, call: { requestStartedAt?: number; cacheTtlSeconds?: number; contextTokens?: number }): void {
      const clock = clocks.get(threadId) ?? {};
      if (call.requestStartedAt !== undefined) clock.requestStartedAt = call.requestStartedAt;
      if (call.cacheTtlSeconds !== undefined) clock.ttlSeconds = call.cacheTtlSeconds;
      if (call.contextTokens !== undefined) clock.contextTokens = call.contextTokens;
      clocks.set(threadId, clock);
    },

    turnStarted(threadId: string, compaction: boolean): void {
      disarm(threadId);
      clocks.set(threadId, { ...clocks.get(threadId), compacting: compaction });
    },

    turnEnded(threadId: string): { cacheExpiresAt: number | undefined } {
      const at = armsAt(threadId);
      if (at !== undefined) armed.set(threadId, deps.after(Math.max(0, at - deps.now()), () => fire(threadId)));
      return { cacheExpiresAt: expiresAt(clocks.get(threadId)) };
    },

    compactsWhenIdle: (threadId: string): boolean => armsAt(threadId) !== undefined,

    settingsChanged(): void {
      for (const threadId of armed.keys()) if (armsAt(threadId) === undefined) disarm(threadId);
    },
  };
}
