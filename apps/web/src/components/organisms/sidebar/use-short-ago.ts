import { useSyncExternalStore } from "react";
import { shortAgo } from "@/ambient/mood";
import { activeLocale, t } from "@/lib/i18n";

const CHECK_MS = 30_000;
const shown = new Set<() => void>();
let timer = 0;

const check = () => { if (document.visibilityState === "visible") for (const listener of shown) listener(); };

function follow(listener: () => void) {
  if (shown.size === 0) {
    timer = window.setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
  }
  shown.add(listener);
  return () => {
    shown.delete(listener);
    if (shown.size > 0) return;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", check);
  };
}

export function useShortAgo(at: number): string {
  const ago = () => shortAgo(at, Date.now(), activeLocale(), t("ambient.now"));
  return useSyncExternalStore(follow, ago, ago);
}
