import { useEffect, useState } from "react";
import type { LocaleKey } from "@/locales";

export const LOAD_GIVE_UP_MS = 8_000;

export function loadingLine({ connected, hydrated, developer, unreachable = false }: {
  connected: boolean; hydrated: boolean; developer: boolean; unreachable?: boolean;
}): { text: LocaleKey; busy: boolean; command: boolean; failed: boolean } {
  if (connected && hydrated) return { text: "app.loading.noBots", busy: false, command: false, failed: false };
  if (unreachable && !hydrated) return { text: "app.loading.unreachable", busy: false, command: developer, failed: true };
  return { text: "app.loading.waking", busy: true, command: developer && !connected, failed: false };
}

/** How long a returning device's loading cover waits for the bots before it hands over to the app's own waking state. */
export const BOOT_COVER_GRACE_MS = 1200;

/** True once `ms` have passed since the first render. */
export function useElapsed(ms: number): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return over;
}

/** True once the first chat read has failed (`AppState.loadFailed`) and the window has been open LOAD_GIVE_UP_MS. */
export function useLoadGaveUp(failed: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LOAD_GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, []);
  return failed && late;
}

/** After this long a waking Tako cloud's line says it is taking longer than usual (the fleet's wakes take about 16 s). */
export const WAKING_SLOW_MS = 60_000;

/** While the first chat read waits on a waking Tako cloud (`AppState.loadWaking`), the line the loader says. */
export function useWakingLine(waking: boolean): LocaleKey | undefined {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waking) return;
    const timer = setTimeout(() => setSlow(true), WAKING_SLOW_MS);
    return () => clearTimeout(timer);
  }, [waking]);
  return waking ? (slow ? "cloudAsleep.wakingSlow" : "cloudAsleep.wakingUp") : undefined;
}

/** After this long on the saved list with no answer yet, the list says its bots are waking up. */
export const WAKING_SAID_AFTER_MS = 800;

/** Whether the saved list has been on screen, unanswered, long enough to say the bots are waking up. */
export function useSavedListWaking(saved: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!saved) return;
    const timer = setTimeout(() => setLate(true), WAKING_SAID_AFTER_MS);
    return () => clearTimeout(timer);
  }, [saved]);
  return saved && late;
}
