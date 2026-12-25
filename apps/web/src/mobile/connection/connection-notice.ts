import { useCallback, useEffect, useState } from "react";

export const STUCK_AFTER_MS = 15_000;
export const RECONNECTING_AFTER_MS = 2_500;
export const WAKE_SLOW_AFTER_MS = 90_000;

export type ConnectionNotice = "offline" | "reconnecting" | "waking" | "stuck" | "wake-slow" | null;

export type NoticeInput = {
  hydrated: boolean; connected: boolean; offline: boolean; waking: boolean; resuming: boolean;
  asleep?: boolean;
  answeredAt?: number | null;
  downSince: number | null; wakingSince: number | null; now: number;
};

export function connectionNotice(input: NoticeInput): ConnectionNotice {
  if (!input.hydrated) return null;
  if (input.offline) return "offline";
  if (input.waking) return input.wakingSince !== null && input.now - input.wakingSince >= WAKE_SLOW_AFTER_MS ? "wake-slow" : "waking";
  if (input.connected || input.resuming || input.asleep) return null;
  if (input.downSince !== null && input.now - input.downSince < RECONNECTING_AFTER_MS) return null;
  if (answeredRecently(input)) return "reconnecting";
  return input.downSince !== null && input.now - input.downSince >= STUCK_AFTER_MS ? "stuck" : "reconnecting";
}

const answeredRecently = (input: Pick<NoticeInput, "answeredAt" | "now">) => input.answeredAt != null && input.now - input.answeredAt < STUCK_AFTER_MS;

const since = { down: null as number | null, waking: null as number | null };
const restarted = new Set<() => void>();

/** Tracks when the connection dropped and when a wake began, once for every screen that asks, and re-renders when a
 * time box runs out. */
export function useConnectionNotice(input: Omit<NoticeInput, "downSince" | "wakingSince" | "now">, clock: () => number = Date.now) {
  const { hydrated, connected, offline, waking, resuming, asleep, answeredAt } = input;
  const down = hydrated && !connected && !offline && !waking && !resuming && !asleep;
  const wakingNow = waking && !offline;
  const [downSince, setDownSince] = useState<number | null>(() => (down ? since.down ??= clock() : null));
  const [wakingSince, setWakingSince] = useState<number | null>(() => (wakingNow ? since.waking ??= clock() : null));
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => { setDownSince(since.down); setWakingSince(since.waking); };
    restarted.add(sync);
    return () => { restarted.delete(sync); };
  }, []);
  useEffect(() => {
    if (down) since.down ??= clock(); else since.down = null;
    setDownSince(since.down);
  }, [down, clock]);
  useEffect(() => {
    if (wakingNow) since.waking ??= clock(); else since.waking = null;
    setWakingSince(since.waking);
  }, [wakingNow, clock]);
  const stuckAt = downSince === null ? null : Math.max(downSince, answeredAt ?? -Infinity) + STUCK_AFTER_MS;
  const quietUntil = downSince === null ? null : downSince + RECONNECTING_AFTER_MS;
  const deadline = quietUntil !== null && quietUntil > clock() ? quietUntil : stuckAt ?? (wakingSince !== null ? wakingSince + WAKE_SLOW_AFTER_MS : null);
  useEffect(() => {
    if (deadline === null) return;
    const wait = deadline - clock();
    if (wait <= 0) return;
    const timer = setTimeout(() => setTick((n) => n + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [deadline, clock]);
  const notice = connectionNotice({ ...input, downSince, wakingSince, now: clock() });
  const restart = useCallback(() => {
    if (since.down !== null) since.down = clock();
    if (since.waking !== null) since.waking = clock();
    for (const sync of restarted) sync();
  }, [clock]);
  return { notice, restart };
}

export const NOTICE_SHOW_AFTER_MS = 400;
export const NOTICE_KEEP_MS = 400;

export function useSteadyNotice(notice: ConnectionNotice, clock: () => number = Date.now): ConnectionNotice {
  const [shown, setShown] = useState<ConnectionNotice>(null);
  const [shownAt, setShownAt] = useState(0);
  const [troubleSince, setTroubleSince] = useState<number | null>(null);
  if (notice !== null && troubleSince === null) setTroubleSince(clock());
  if (notice === null && troubleSince !== null) setTroubleSince(null);
  useEffect(() => {
    if (notice === shown) return;
    if (notice !== null && shown !== null) { setShown(notice); return; }
    const wait = notice !== null ? (troubleSince ?? clock()) + NOTICE_SHOW_AFTER_MS - clock() : shownAt + NOTICE_KEEP_MS - clock();
    const settle = () => { if (notice !== null) setShownAt(clock()); setShown(notice); };
    if (wait <= 0) { settle(); return; }
    const timer = setTimeout(settle, wait);
    return () => clearTimeout(timer);
  }, [notice, shown, shownAt, troubleSince, clock]);
  return shown;
}
