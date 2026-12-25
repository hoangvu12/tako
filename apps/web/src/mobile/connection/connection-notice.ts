import { useCallback, useEffect, useState } from "react";

export const STUCK_AFTER_MS = 15_000;
export const RECONNECTING_AFTER_MS = 2_500;

export type ConnectionNotice = "offline" | "reconnecting" | "stuck" | null;

export type NoticeInput = {
  hydrated: boolean; connected: boolean; offline: boolean; resuming: boolean;
  answeredAt?: number | null;
  downSince: number | null; now: number;
};

export function connectionNotice(input: NoticeInput): ConnectionNotice {
  if (!input.hydrated) return null;
  if (input.offline) return "offline";
  if (input.connected || input.resuming) return null;
  if (input.downSince !== null && input.now - input.downSince < RECONNECTING_AFTER_MS) return null;
  if (answeredRecently(input)) return "reconnecting";
  return input.downSince !== null && input.now - input.downSince >= STUCK_AFTER_MS ? "stuck" : "reconnecting";
}

const answeredRecently = (input: Pick<NoticeInput, "answeredAt" | "now">) => input.answeredAt != null && input.now - input.answeredAt < STUCK_AFTER_MS;

const since = { down: null as number | null };
const restarted = new Set<() => void>();

export function useConnectionNotice(input: Omit<NoticeInput, "downSince" | "now">) {
  const { hydrated, connected, offline, resuming, answeredAt } = input;
  const down = hydrated && !connected && !offline && !resuming;
  const [downSince, setDownSince] = useState<number | null>(() => (down ? since.down ??= Date.now() : null));
  const [, setTick] = useState(0);
  useEffect(() => {
    const sync = () => setDownSince(since.down);
    restarted.add(sync);
    return () => { restarted.delete(sync); };
  }, []);
  useEffect(() => {
    if (down) since.down ??= Date.now(); else since.down = null;
    setDownSince(since.down);
  }, [down]);
  const stuckAt = downSince === null ? null : Math.max(downSince, answeredAt ?? -Infinity) + STUCK_AFTER_MS;
  const quietUntil = downSince === null ? null : downSince + RECONNECTING_AFTER_MS;
  const deadline = quietUntil !== null && quietUntil > Date.now() ? quietUntil : stuckAt;
  useEffect(() => {
    if (deadline === null) return;
    const wait = deadline - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => setTick((n) => n + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [deadline]);
  const notice = connectionNotice({ ...input, downSince, now: Date.now() });
  const restart = useCallback(() => {
    if (since.down !== null) since.down = Date.now();
    for (const sync of restarted) sync();
  }, []);
  return { notice, restart };
}

export const NOTICE_SHOW_AFTER_MS = 400;
export const NOTICE_KEEP_MS = 400;

export function useSteadyNotice(notice: ConnectionNotice): ConnectionNotice {
  const [shown, setShown] = useState<ConnectionNotice>(null);
  const [shownAt, setShownAt] = useState(0);
  const [troubleSince, setTroubleSince] = useState<number | null>(null);
  if (notice !== null && troubleSince === null) setTroubleSince(Date.now());
  if (notice === null && troubleSince !== null) setTroubleSince(null);
  useEffect(() => {
    if (notice === shown) return;
    if (notice !== null && shown !== null) { setShown(notice); return; }
    const wait = notice !== null ? (troubleSince ?? Date.now()) + NOTICE_SHOW_AFTER_MS - Date.now() : shownAt + NOTICE_KEEP_MS - Date.now();
    const settle = () => { if (notice !== null) setShownAt(Date.now()); setShown(notice); };
    if (wait <= 0) { settle(); return; }
    const timer = setTimeout(settle, wait);
    return () => clearTimeout(timer);
  }, [notice, shown, shownAt, troubleSince]);
  return shown;
}
