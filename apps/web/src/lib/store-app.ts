import { PANEL_TABS, type PanelTab } from "@/components/bot-panel/page-registry";

/** Inside the phone app's own shell (installed, or its web preview), not a narrow desktop window. */
export function phoneApp(): boolean {
  return Boolean(globalThis.document?.documentElement?.dataset?.mobileApp);
}

/** Every app shows a bot's screen view and computer, the iPhone included. Known open
 * risk: App Store review may read it as a remote view of a computer under guideline 4.2.7. */
export function screenViewAllowed(): boolean {
  return true;
}

/** The bot and room panel tabs this app shows. */
export function panelTabs(of: "bot" | "room" = "bot"): readonly PanelTab[] {
  const shown: Partial<Record<PanelTab, boolean>> = { computer: phoneApp() && screenViewAllowed(), designs: of === "bot" && !phoneApp() };
  return PANEL_TABS.filter((tab) => shown[tab] !== false);
}
