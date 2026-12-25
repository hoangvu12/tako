import { useEffect, useState } from "react";
import type { LocaleKey } from "@/locales";

export const LOAD_GIVE_UP_MS = 8_000;

export function loadingLine({ connected, hydrated, developer, unreachable }: {
  connected: boolean; hydrated: boolean; developer: boolean; unreachable: boolean;
}): { text: LocaleKey; busy: boolean; command: boolean; failed: boolean } {
  if (connected && hydrated) return { text: "app.loading.noBots", busy: false, command: false, failed: false };
  if (unreachable && !hydrated) return { text: "app.loading.unreachable", busy: false, command: developer, failed: true };
  return { text: "app.loading.waking", busy: true, command: developer && !connected, failed: false };
}

export const BOOT_COVER_GRACE_MS = 1200;

export function useElapsed(ms: number): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return over;
}

export function useLoadGaveUp(failed: boolean): boolean {
  const late = useElapsed(LOAD_GIVE_UP_MS);
  return failed && late;
}

function useHeldFor(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!on) return;
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return on && late;
}

/** After this long a waking Tako cloud's line says it is taking longer than usual (the fleet's wakes take about 16 s). */
export const WAKING_SLOW_MS = 60_000;

/** While the first chat read waits on a waking Tako cloud (`AppState.loadWaking`), the line the loader says. */
export function useWakingLine(waking: boolean): LocaleKey | undefined {
  const slow = useHeldFor(waking, WAKING_SLOW_MS);
  return waking ? (slow ? "cloudAsleep.wakingSlow" : "cloudAsleep.wakingUp") : undefined;
}

export const WAKING_SAID_AFTER_MS = 800;

export function useSavedListWaking(saved: boolean): boolean {
  return useHeldFor(saved, WAKING_SAID_AFTER_MS);
}
