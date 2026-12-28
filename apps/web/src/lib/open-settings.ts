// where each setting lives and the action that opens Settings there: kept apart from the Settings screens so a link to
// Settings from the chat or the panel never pulls those screens into the launch bundle
import { useSyncExternalStore } from "react";
import type { LocaleKey } from "@/locales";
import type { Action, AppSettingsSection } from "@/state/store";
import type { IconName } from "@/components/atoms/icons/Icon";
import { openBotSettings as openBotPanel } from "@/components/organisms/bot-panel/panel-link";
import type { JobRef } from "@/state/server-data/known-jobs";
import type { ServiceId } from "@/components/organisms/voice/choose/services";
import { ADVANCED_PAGES as PAGES, SETTINGS_PANES as PANES, type AppPlace, type BotSettingsPage } from "../../../../packages/shared/app-places";
import type { MessengerPlatform } from "../../../../packages/shared/messengers";
import { phoneApp } from "./store-app";

export type AdvancedPage = (typeof PAGES)[number]["id"];

export const ADVANCED_PAGES: ReadonlyArray<{ id: AdvancedPage; labelKey: LocaleKey; icon: IconName; sections: readonly AppSettingsSection[] }> = PAGES;

export type SettingsPane = (typeof PANES)[number]["id"];

export const SETTINGS_PANES: ReadonlyArray<{ id: SettingsPane; labelKey: LocaleKey; icon: IconName; sections: readonly AppSettingsSection[]; rail?: false }> = PANES;

export type SettingsLocation = { pane: SettingsPane; page?: AdvancedPage };

/** Where a section lives now: its pane, and inside Advanced its page. Every old deep link lands somewhere. */
export function settingsLocation(section: AppSettingsSection): SettingsLocation {
  const page = ADVANCED_PAGES.find((entry) => entry.sections.includes(section));
  if (page) return { pane: "advanced", page: page.id };
  return { pane: SETTINGS_PANES.find((pane) => pane.sections.includes(section))?.id ?? "general" };
}

/** Open Settings at a pane, an Advanced page, or the section that holds a setting. */
export function openSettings(target: SettingsPane | AdvancedPage | AppSettingsSection = "general"): Extract<Action, { type: "toggleAppSettings" }> {
  const pane = SETTINGS_PANES.find((entry) => entry.id === target);
  const page = ADVANCED_PAGES.find((entry) => entry.id === target);
  const section = pane ? pane.sections[0]! : page ? page.sections[0]! : (target as AppSettingsSection);
  return { type: "toggleAppSettings", open: true, section };
}

export function modelsPageHere(): boolean {
  return !phoneApp();
}

export type BotSettingsTarget = { id: string; row: BotSettingsPage } | { id: string; row: "chatApps"; chatApp: MessengerPlatform } | { id: string; row: "jobs"; job: JobRef };
export type SettingsBotTarget = BotSettingsTarget & { nonce: number };

let botTarget: SettingsBotTarget | null = null;
let nonce = 0;
const watchers = new Set<() => void>();
const notify = () => { for (const watch of Array.from(watchers)) watch(); };
const subscribe = (watch: () => void) => { watchers.add(watch); return () => { watchers.delete(watch); }; };

export function openBotSettings(target: BotSettingsTarget): Action {
  botTarget = { ...target, nonce: ++nonce };
  notify();
  return { type: "toggleAppSettings", open: true, section: "bots" };
}

let voiceService: ServiceId | null = null;

export function openVoiceService(service: ServiceId): Action {
  voiceService = service;
  notify();
  return openSettings("voice");
}

export function useVoiceServiceTarget(): ServiceId | null {
  return useSyncExternalStore(subscribe, () => voiceService, () => voiceService);
}

export function consumeVoiceServiceTarget(): void {
  if (!voiceService) return;
  voiceService = null;
  notify();
}

export function openPlace({ target }: AppPlace, botId: string, dispatch: (action: Action) => void): void {
  switch (target.kind) {
    case "settings": return dispatch({ type: "toggleAppSettings", open: true, section: target.section, markedLabel: target.labelOnPage });
    case "bot": return target.row === "approvals" ? openBotPanel(dispatch, "access", { botId }) : dispatch(openBotSettings({ id: botId, row: target.row }));
    case "apps": return dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  }
}

/** The bot asked for, until Settings has acted on it. */
export function useBotTarget(): SettingsBotTarget | null {
  return useSyncExternalStore(subscribe, () => botTarget, () => botTarget);
}

export function consumeBotTarget(): void {
  if (!botTarget) return;
  botTarget = null;
  notify();
}
