import type { LocaleKey } from "@/locales";
import type { JobRef } from "@/state/server-data/known-jobs";
import type { BotSettingsSection } from "@/state/store";
import { requestPanelModal, type SheetPage } from "@/components/organisms/bot-panel/modals/panel-modal";

export const PANEL_TABS = ["details", "computer", "designs", "advanced"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export const TAB_LABEL: Record<PanelTab, LocaleKey> = {
  details: "botPanel.tab.details",
  computer: "botPanel.tab.computer",
  designs: "botPanel.tab.designs",
  advanced: "botPanel.tab.advanced",
};

export const PAGES = {
  routines: { title: "botPanel.ui.botSettingsSimpleRoutines", home: "details" },
  library: { title: "botPanel.tab.library", home: "advanced" },
  files: { title: "documents.files", home: "advanced" },
  document: { title: "documents.page", home: "advanced" },
} as const satisfies Record<string, { title: LocaleKey; home: PanelTab }>;

export type PanelPage = keyof typeof PAGES;
export type LinkedPage = "settings" | "mcp" | PanelPage | SheetPage;

const isPanelPage = (page: LinkedPage): page is PanelPage => page in PAGES;

export interface PanelTarget {
  tab: PanelTab;
  page?: PanelPage;
  anchor?: string;
  sheet?: SheetPage;
  job?: JobRef;
}

const SECTION_TARGET: Record<BotSettingsSection, PanelTarget> = {
  overview: { tab: "details" },
  identity: { tab: "advanced", sheet: "identity" },
  soul: { tab: "advanced", sheet: "instructions" },
  skills: { tab: "advanced", sheet: "skills" },
  memory: { tab: "advanced", sheet: "memory" },
  library: { tab: "advanced", anchor: "library" },
  routines: { tab: "details", page: "routines" },
  access: { tab: "advanced", anchor: "access" },
  model: { tab: "details", anchor: "model" },
  permissions: { tab: "advanced", sheet: "permissions" },
  voice: { tab: "advanced", anchor: "call" },
  history: { tab: "details" },
  usage: { tab: "details", anchor: "model" },
  computer: { tab: "computer" },
};

export function sectionTarget(section: BotSettingsSection): PanelTarget {
  return SECTION_TARGET[section];
}

export function pageTarget(page: LinkedPage): PanelTarget {
  if (page === "settings") return { tab: "advanced" };
  if (page === "mcp") return { tab: "advanced", sheet: "tools" };
  return isPanelPage(page) ? { tab: PAGES[page].home, page } : { tab: "advanced", sheet: page };
}

export function openSheetOf(target: PanelTarget): void {
  if (target.sheet) requestPanelModal(target.sheet, target.job);
}
