import { useSyncExternalStore } from "react";

import type { Action, BotSettingsSection } from "@/state/store";
import { isSimplePage, PAGES, resolveTarget, sectionTarget, type PageId, type PanelTarget, type SimplePageId } from "./page-registry";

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
  if (ours?.page === "mcp" || ours?.page === "tools") return { tab: "advanced", sheet: "tools" };
  if (ours?.page && isSimplePage(ours.page)) return resolveTarget({ tab: PAGES[ours.page].home, page: ours.page });
  return ours?.anchor ? { ...sectionTarget(section), anchor: ours.anchor } : sectionTarget(section);
}

export function openBotSettingsPage(dispatch: (action: Action) => void, botId: string, page: SimplePageId = "settings"): void {
  openBotSettings(dispatch, "overview", { botId, page });
}
