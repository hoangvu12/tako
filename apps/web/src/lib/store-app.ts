import { PANEL_TABS, type PanelTab } from "@/components/organisms/bot-panel/page-registry";

export function phoneApp(): boolean {
  return Boolean(globalThis.document?.documentElement?.dataset?.mobileApp);
}

/** Known open risk: App Store review may read it as a remote view of a computer under guideline 4.2.7. */
export function screenViewAllowed(): boolean {
  return true;
}

export function panelTabs(): readonly PanelTab[] {
  const shown: Partial<Record<PanelTab, boolean>> = { computer: phoneApp() && screenViewAllowed(), designs: !phoneApp() };
  return PANEL_TABS.filter((tab) => shown[tab] !== false);
}
