import { useEffect, useRef } from "react";
import { useLanguageChoice } from "@/lib/language-preference";
import { duePing, presenceBody, shownLanguage } from "@/lib/presence-client";
import { api, type AppState } from "@/state/store";

const ACTIVITY = ["focus", "pointerdown", "keydown"] as const;

/** The bot conversation open in front of the person, if one is. */
function openChat(state: AppState): string | undefined {
  const bot = state.bots.find((candidate) => candidate.id === state.selectedId);
  return bot ? bot.switchingTo ?? bot.threadId : undefined;
}

export function usePresence(state: AppState): void {
  const lastPing = useRef<number | null>(null);
  const language = shownLanguage(state.config?.language, useLanguageChoice());
  const latest = useRef({ state, language });
  latest.current = { state, language };
  const sentLanguage = useRef(language);
  const pingNow = useRef<() => void>(() => {});
  useEffect(() => {
    if (!state.hydrated) return;
    const ping = (force = false) => {
      const now = Date.now();
      if (!force && !duePing(lastPing.current, now)) return;
      lastPing.current = now;
      sentLanguage.current = latest.current.language;
      const body = presenceBody(Intl.DateTimeFormat().resolvedOptions().timeZone, sentLanguage.current, openChat(latest.current.state));
      void api("/api/presence/active", { method: "POST", body: JSON.stringify(body) }).catch(() => {});
    };
    const onActivity = () => ping();
    const onVisible = () => { if (document.visibilityState === "visible") ping(); };
    pingNow.current = () => ping(true);
    onVisible();
    for (const name of ACTIVITY) window.addEventListener(name, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      pingNow.current = () => {};
      for (const name of ACTIVITY) window.removeEventListener(name, onActivity);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [state.hydrated]);
  useEffect(() => {
    if (language !== sentLanguage.current) pingNow.current();
  }, [language]);
}
