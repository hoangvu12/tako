import { useEffect, useMemo, useState } from "react";
import type { Design } from "../../../../../../packages/shared/design/design";
import { useLiveDesign } from "./live-design";
import { isPlaying, shownAt } from "./playback";

const REDRAW_MS = 32;

export function useNow(every: "frame" | number | null): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (every === null) return;
    const tick = () => setNow(performance.now());
    if (every !== "frame") {
      const timer = setInterval(tick, every);
      return () => clearInterval(timer);
    }
    let next = requestAnimationFrame(function step() {
      tick();
      next = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(next);
  }, [every]);
  return now;
}

export function usePlayedDesign(botId: string, designId: string, revision: number) {
  const live = useLiveDesign(botId, designId, revision);
  const { play } = live;
  const [plays, setPlays] = useState(false);
  const now = Math.max(useNow(plays ? "frame" : null), play?.since ?? 0);
  const playsNow = play !== null && isPlaying(play, now);
  if (plays !== playsNow) setPlays(playsNow);
  const redraw = Math.ceil(now / REDRAW_MS) * REDRAW_MS;
  const design: Design | null = useMemo(() => play && shownAt(play, redraw), [play, redraw]);
  return { ...live, design, now, playsNow };
}

export type PlayedDesign = ReturnType<typeof usePlayedDesign>;
