import type { Bot } from "@/state/store";

/** The speed a call with this bot speaks at: its own when set, else `fallback` (the call's global speed). */
export const callSpeedFor = (bot: Pick<Bot, "voiceSpeed">, fallback: number): number => (bot.voiceSpeed ? Number(bot.voiceSpeed) : fallback);

/** The language a call with this bot listens and speaks in; undefined for Auto-detect. */
export const callLanguageFor = (bot: Pick<Bot, "voiceLanguage">): string | undefined => (bot.voiceLanguage === "auto" ? undefined : bot.voiceLanguage);
