import { PANEL_TABS, type PanelTab } from "@/components/organisms/bot-panel/page-registry";

export function phoneApp(): boolean {
  return Boolean(globalThis.document?.documentElement?.dataset?.mobileApp);
}

export function panelTabs(): readonly PanelTab[] {
  const shown: Partial<Record<PanelTab, boolean>> = { computer: phoneApp(), designs: !phoneApp() };
  return PANEL_TABS.filter((tab) => shown[tab] !== false);
}
