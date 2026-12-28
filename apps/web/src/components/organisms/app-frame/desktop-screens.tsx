import { kindOf } from "@/components/organisms/right-side/tab-kinds";
import { PanelAdvancedTab, PanelAvatarEditor, PanelDetailsTab, PanelPageBody } from "@/components/organisms/bot-panel/panel-screens";
import { EngineSetupCard, lazyScreen } from "./lazy-screens";

export const KeyboardShortcutsModal = lazyScreen("KeyboardShortcutsModal", async () => (await import("./KeyboardShortcutsModal")).KeyboardShortcutsModal);
export const SettingsModal = lazyScreen("SettingsModal", async () => (await import("@/components/organisms/settings/SettingsModal")).SettingsModal);

const MOST_OPENED_FIRST = [
  SettingsModal, KeyboardShortcutsModal,
  kindOf({ kind: "inbox" }).Draw, EngineSetupCard,
];
const DEV_SCREENS = [
  ...MOST_OPENED_FIRST,
  PanelDetailsTab, PanelAdvancedTab, PanelPageBody, PanelAvatarEditor,
];

if (typeof location !== "undefined" && new URLSearchParams(location.search).has("desktop-settings")) {
  void SettingsModal.preload().catch(() => {});
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const REMOTE_PRELOAD_AFTER_MS = 5_000;
const DEV_PRELOAD_AFTER_MS = 1_500;

const opensFastAnyway = (hostname: string, dev: boolean) => !dev && LOCAL_HOSTS.has(hostname);

export function preloadScreens(hostname = location.hostname, dev = false): () => void {
  if (opensFastAnyway(hostname, dev)) return () => {};
  const list = dev ? DEV_SCREENS : MOST_OPENED_FIRST;
  const delayMs = dev ? DEV_PRELOAD_AFTER_MS : REMOTE_PRELOAD_AFTER_MS;
  let stopped = false;
  let cancelWait = () => {};
  const whenIdle = (run: () => void) => {
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(run, { timeout: 2_000 });
      cancelWait = () => cancelIdleCallback(handle);
    } else {
      // Safari has no requestIdleCallback.
      const timer = setTimeout(run, 1_000);
      cancelWait = () => clearTimeout(timer);
    }
  };
  const fetchFrom = (index: number) => {
    const screen = list[index];
    if (!screen) return;
    whenIdle(() => {
      void screen.preload().catch(() => {}).then(() => {
        if (!stopped) fetchFrom(index + 1);
      });
    });
  };
  const start = setTimeout(() => fetchFrom(0), delayMs);
  cancelWait = () => clearTimeout(start);
  return () => {
    stopped = true;
    cancelWait();
  };
}
