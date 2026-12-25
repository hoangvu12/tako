import { useSyncExternalStore } from "react";

import type { Action, BotSettingsSection } from "@/state/store";
import { PAGES, SECTION_TARGET, type PageId, type PanelTarget } from "./page-registry";

export interface PanelLink {
  section: BotSettingsSection;
  page?: PageId;
  anchor?: string;
  nonce: number;
}

let latest: PanelLink | null = null;
const watchers = new Set<() => void>();

export function openBotSettings(
  dispatch: (action: Action) => void,
  section: BotSettingsSection,
  options: { botId?: string; page?: PageId; anchor?: string } = {},
): void {
  latest = { section, ...(options.page ? { page: options.page } : {}), ...(options.anchor ? { anchor: options.anchor } : {}), nonce: (latest?.nonce ?? 0) + 1 };
  dispatch({ type: "toggleSettings", open: true, section, ...(options.botId !== undefined ? { botId: options.botId } : {}) });
  for (const watch of Array.from(watchers)) watch();
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

const snapshot = () => latest;

export function usePanelLink(): PanelLink | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function linkTarget(section: BotSettingsSection, link: PanelLink | null): PanelTarget {
  const ours = link?.section === section ? link : null;
  const page = ours?.page;
  if (page === "settings") return { tab: "advanced" };
  if (page === "mcp" || page === "tools") return { tab: "advanced", sheet: "tools" };
  if (page === "memory" || page === "folder") return { tab: "advanced", sheet: page };
  if (page && page !== "where") return { tab: PAGES[page].home, page };
  return ours?.anchor ? { ...SECTION_TARGET[section], anchor: ours.anchor } : SECTION_TARGET[section];
}

export function openBotSettingsPage(dispatch: (action: Action) => void, botId: string, page: PageId = "settings"): void {
  openBotSettings(dispatch, "overview", { botId, page });
}
