import type { Bot } from "@/state/store";

export const callSpeedFor = (bot: Pick<Bot, "voiceSpeed">, fallback: number): number => (bot.voiceSpeed ? Number(bot.voiceSpeed) : fallback);

export const callLanguageFor = (bot: Pick<Bot, "voiceLanguage">): string | undefined => (bot.voiceLanguage === "auto" ? undefined : bot.voiceLanguage);
