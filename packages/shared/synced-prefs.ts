export const SYNCED_UI_PREFS = [
  "tako-skin", "tako-font", "tako-chat-width", "tako-send-key", "tako-follow-up-v2", "tako-show-run-card", "tako-color-user-bubbles",
  "tako-halloween-dress", "tako-language", "tako-notification-sounds", "tako-finished-notifications", "tako-notification-sound",
  "tako.callMode.v1", "tako.sidebarDensity", "tako.sidebarCollapsedSections.v1", "tako.sidebarSectionOrder.v1",
  "tako.sidebarSectionOrder.simple.v1", "tako.starredModels.v1", "tako.aiOrder.v1",
] as const;
export type SyncedUiPref = (typeof SYNCED_UI_PREFS)[number];
