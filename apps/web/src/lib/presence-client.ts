import { knownLocales, resolveLocale } from "@/lib/i18n";
import { effectiveLanguage, languageChoice } from "@/lib/language-preference";

export const PRESENCE_MIN_INTERVAL_MS = 60_000;

/** The pack the app shows, worked out as App does rather than read from i18n, which a first ping can reach before App applies it. */
export function shownLanguage(serverDefault: string | undefined, choice: string | null = languageChoice()): string {
  return resolveLocale(effectiveLanguage(choice, serverDefault) || globalThis.navigator?.language, knownLocales());
}

export function presenceBody(timeZone: string, language: string, threadId?: string): { timeZone?: string; language: string; threadId?: string } {
  return { ...(timeZone ? { timeZone } : {}), language, ...(threadId ? { threadId } : {}) };
}

export function duePing(lastAt: number | null, now: number): boolean {
  return lastAt === null || now - lastAt >= PRESENCE_MIN_INTERVAL_MS;
}
