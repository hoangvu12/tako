import type { BotSettingsSection } from "@/state/store";
import { savedHere } from "@/lib/saved";

export const LAST_BOT_SECTION_KEY = "duskbot.lastBotSection.v1";

export const BOT_SETTINGS_SECTION_IDS: readonly BotSettingsSection[] = [
  "overview",
  "identity",
  "soul",
  "skills",
  "memory",
  "library",
  "routines",
  "access",
  "model",
  "permissions",
  "voice",
  "visibility",
  "history",
  "usage",
  "computer",
];

export function readLastBotSection(): BotSettingsSection | null {
  try {
    const stored = savedHere()?.getItem(LAST_BOT_SECTION_KEY);
    return stored && (BOT_SETTINGS_SECTION_IDS as readonly string[]).includes(stored)
      ? stored as BotSettingsSection
      : null;
  } catch {
    return null;
  }
}

export function rememberBotSection(section: BotSettingsSection): void {
  try {
    savedHere()?.setItem(LAST_BOT_SECTION_KEY, section);
  } catch {
  }
}

export function withLastBotSection<State extends { botSettingsSection: BotSettingsSection; botSettingsSectionStored: boolean }>(state: State): State {
  const section = readLastBotSection();
  return section ? { ...state, botSettingsSection: section, botSettingsSectionStored: true } : state;
}
