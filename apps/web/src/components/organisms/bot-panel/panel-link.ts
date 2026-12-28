import { useSyncExternalStore } from "react";

import { openBotSettings as openInSettings } from "@/lib/open-settings";
import { phoneApp } from "@/lib/store-app";
import type { JobRef } from "@/state/server-data/known-jobs";
import type { Action, BotSettingsSection } from "@/state/store";
import { pageTarget, sectionTarget, type LinkedPage, type PanelTarget } from "./page-registry";

export interface PanelLink {
  section: BotSettingsSection;
  page?: LinkedPage;
  anchor?: string;
  job?: JobRef;
  nonce: number;
}

let latest: PanelLink | null = null;
const watchers = new Set<() => void>();

export function openBotSettings(
  dispatch: (action: Action) => void,
  section: BotSettingsSection,
  options: { botId?: string; page?: LinkedPage; anchor?: string; job?: JobRef } = {},
): void {
  latest = { section, ...(options.page ? { page: options.page } : {}), ...(options.anchor ? { anchor: options.anchor } : {}), ...(options.job ? { job: options.job } : {}), nonce: (latest?.nonce ?? 0) + 1 };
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
  if (ours?.page) return { ...pageTarget(ours.page), ...(ours.job ? { job: ours.job } : {}) };
  return ours?.anchor ? { ...sectionTarget(section), anchor: ours.anchor } : sectionTarget(section);
}

export function openBotSettingsPage(dispatch: (action: Action) => void, botId: string, page: LinkedPage = "settings"): void {
  const { sheet } = pageTarget(page);
  if (sheet && !phoneApp()) dispatch(openInSettings({ id: botId, row: sheet }));
  else openBotSettings(dispatch, "overview", { botId, page });
}

export function openKnownJob(dispatch: (action: Action) => void, botId: string, job: JobRef): void {
  if (phoneApp()) openBotSettings(dispatch, "overview", { botId, page: "jobs", job });
  else dispatch(openInSettings({ id: botId, row: "jobs", job }));
}
