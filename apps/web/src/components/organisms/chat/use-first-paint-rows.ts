import { startTransition, use, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { phoneApp } from "@/lib/store-app";
import type { Message } from "@/state/store";
import { fillsScreen } from "./fills-screen";
import { TranscriptStaging } from "./transcript-staging";

export const FIRST_PAINT_ROWS = 16;
const FILL_STEP_ROWS = 8;
const MOUNT_STEP_ROWS = 24;
const PHONE_FIRST_PAINT_ROWS = 8;
const firstPaintRows = () => phoneApp() ? PHONE_FIRST_PAINT_ROWS : FIRST_PAINT_ROWS;

export function useFirstPaintRows(key: string, rows: Message[], hold: boolean, scrollRef?: RefObject<HTMLElement | null>, pinned = false): Message[] {
  const first = firstPaintRows();
  const total = rows.length;
  const startOf = (chat: string) => ({ key: chat, count: hold || total <= first ? Infinity : first });
  const [painted, setShown] = useState(() => startOf(key));
  const shown = painted.key !== key ? startOf(key) : hold || painted.count >= total ? { key, count: Infinity } : painted;
  if (shown.key !== painted.key || shown.count !== painted.count) setShown(shown);
  const { count } = shown;
  const filled = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (filled.current !== key) filled.current = null;
    const el = scrollRef?.current;
    if (!el || count >= total || filled.current === key) return;
    if (fillsScreen(el)) { filled.current = key; return; }
    setShown({ key, count: count + FILL_STEP_ROWS >= total ? Infinity : count + FILL_STEP_ROWS });
  }, [key, count, total, scrollRef]);
  const stayAtNewest = useEffectEvent(() => { const el = scrollRef?.current; if (el && pinned) el.scrollTop = el.scrollHeight; });
  useLayoutEffect(() => stayAtNewest(), [count, scrollRef]);
  const staging = use(TranscriptStaging);
  useEffect(() => {
    if (count >= total) return;
    const step = () => startTransition(() => setShown({ key, count: count + MOUNT_STEP_ROWS >= total ? Infinity : count + MOUNT_STEP_ROWS }));
    if (staging.afterSlide) return staging.afterSlide(step);
    step();
  }, [key, count, total, hold, staging]);
  return useMemo(() => (count >= rows.length ? rows : rows.slice(-count)), [count, rows]);
}
