import { useEffect, useState } from "react";

import { useTurnLive, type LiveStatus } from "@/state/turn-status";
import { useLiveReplyActive } from "@/state/live-reply";
import { useStoppedAt } from "@/lib/stop-turn";
import { lastNonReceipt } from "@/lib/receipts";
import { botActivityAt } from "@/lib/sidebar-layout";
import type { MarkState } from "./mascot-engine";
import { presenceKind, TYPING_MARK, useHeldPresence, workingMark } from "@/lib/presence-mark";

/** A turn's finished or failed state shows this long after it settles. */
export const SETTLED_HOLD_MS = 8000;
/** A bot with no activity for this long sleeps. */
export const QUIET_SLEEP_MS = 30 * 60_000;
/** A sleeping bot that becomes active shows waking this long first. */
export const WAKING_MS = 1600;

export type TurnOutcome = "success" | "error" | "cancelled";

export interface TurnFacts {
  /** A turn is running. */
  running: boolean;
  /** The reply's words are streaming in. */
  composing: boolean;
  /** What the running turn reports doing now. */
  activity?: LiveStatus["activity"] | null;
  /** A card or question waits on the person, with no turn running. */
  awaiting: boolean;
  /** The newest turn's end, held for 8 s. */
  settled?: { at: number; outcome: TurnOutcome } | null;
}

const STEP_STATES: Record<NonNullable<TurnFacts["activity"]>, MarkState> = {
  thinking: "thinking",
  reply: "streaming",
  read: "reading",
  fetch: "reading",
  web: "searching",
  search: "searching",
  command: "running",
  write: "coding",
  edit: "coding",
  tool: "working",
};

export function turnMarkState(facts: TurnFacts, now: number): MarkState {
  if (facts.running) return facts.composing ? "streaming" : facts.activity ? STEP_STATES[facts.activity] : "thinking";
  if (facts.awaiting) return "blocked";
  const settled = facts.settled;
  if (!settled || now >= settled.at + SETTLED_HOLD_MS) return "idle";
  return settled.outcome === "success" ? "finished" : settled.outcome === "error" ? "failed" : "idle";
}

const seenTurns = new Map<string, { running: boolean; settled: TurnFacts["settled"]; marks: number }>();

export interface MarkBot {
  threadId?: string | null;
  busy?: boolean;
  activity?: string | null;
  messages?: ReadonlyArray<{ kind: string; tool?: { ok?: boolean } }>;
  tasks?: Parameters<typeof botActivityAt>[0]["tasks"];
  createdAt?: number;
}

function useRerenderAt(at: number) {
  const [, wake] = useState(0);
  useEffect(() => {
    const left = at - Date.now();
    if (!Number.isFinite(left) || left <= 0) return;
    const timer = setTimeout(() => wake((tick) => tick + 1), left);
    return () => clearTimeout(timer);
  }, [at]);
}

function useSleepAndWake(awake: MarkState, quietSince: number): MarkState {
  const sleepsAt = quietSince > 0 ? quietSince + QUIET_SLEEP_MS : Infinity;
  useRerenderAt(sleepsAt);
  const shown = awake === "idle" && Date.now() >= sleepsAt ? "sleeping" : awake;
  const [asleep, setAsleep] = useState(shown === "sleeping");
  const [wokeAt, setWokeAt] = useState<number | null>(null);
  if (asleep !== (shown === "sleeping")) {
    setAsleep(!asleep);
    setWokeAt(asleep ? Date.now() : null);
  }
  const wakingUntil = wokeAt === null ? -Infinity : wokeAt + WAKING_MS;
  useRerenderAt(wakingUntil);
  return Date.now() < wakingUntil ? "waking" : shown;
}

export function useBotMarkState(bot: MarkBot): MarkState {
  const threadId = bot.threadId ?? "";
  const live = useTurnLive(threadId || null);
  const composing = useLiveReplyActive(threadId || null);
  const stoppedAt = useStoppedAt(threadId);
  const running = Boolean(bot.busy);
  const last = lastNonReceipt(bot.messages);
  const failed = last?.kind === "activity" && last.tool?.ok === false;
  const [settled, setSettled] = useState<TurnFacts["settled"]>(() => seenTurns.get(threadId)?.settled ?? null);
  const [wasRunning, setWasRunning] = useState(() => seenTurns.get(threadId)?.running ?? running);
  useEffect(() => {
    if (!threadId) return;
    const seen = seenTurns.get(threadId) ?? { running: false, settled: null, marks: 0 };
    seen.marks += 1;
    seenTurns.set(threadId, seen);
    return () => {
      seen.marks -= 1;
      if (seen.marks === 0) seenTurns.delete(threadId);
    };
  }, [threadId]);
  useEffect(() => {
    const seen = seenTurns.get(threadId);
    if (seen) Object.assign(seen, { running, settled });
  }, [threadId, running, settled]);
  if (wasRunning !== running) {
    setWasRunning(running);
    const now = Date.now();
    const stopped = stoppedAt !== undefined && now - stoppedAt < SETTLED_HOLD_MS;
    setSettled(running ? null : { at: now, outcome: stopped ? "cancelled" : failed ? "error" : "success" });
  }
  useRerenderAt(settled ? settled.at + SETTLED_HOLD_MS : -Infinity);
  // a running turn shows the typing dots only while its reply is being written, and the bot's own mascot at work otherwise
  const activity = live.status?.activity;
  const presence = useHeldPresence(running ? presenceKind({ writing: composing, activity, worked: true }) : null);
  const awake = presence ? presence === "typing" ? TYPING_MARK : workingMark(activity) : turnMarkState({
    running,
    composing: composing || live.status?.activity === "reply",
    activity: running ? live.status?.activity ?? null : null,
    awaiting: bot.activity === "waiting-on-you",
    settled,
  }, Date.now());
  return useSleepAndWake(awake, botActivityAt(bot));
}
