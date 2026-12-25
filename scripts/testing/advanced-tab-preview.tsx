// Settings as the desktop app shows it, opened on ?pane= (advanced by default), against a fixture server. ?skin=.
// Served only by scripts/verify-advanced-tab.ts.
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { SettingsModal } from "../../apps/web/src/components/SettingsModal";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { openSettings, type SettingsPane } from "../../apps/web/src/lib/open-settings";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";
import "../../apps/web/src/styles/desktop-motion.css";

const params = new URLSearchParams(location.search);
setLocale("en");
setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "grok") as SkinId);
window.takoDesktop = { platform: "darwin", app: { version: "0.2.34", ownPage: true }, getCapabilities: async () => initialDesktopCapabilities() } as unknown as typeof window.takoDesktop;

function Preview() {
  const { state, dispatch } = useStore();
  useEffect(() => { dispatch(openSettings((params.get("pane") ?? "advanced") as SettingsPane)); }, [dispatch]);
  return <main data-preview-ready={state.config ? "" : undefined} className="min-h-[100dvh] bg-app"><SettingsModal /></main>;
}
createRoot(document.getElementById("root")!).render(<StoreProvider><DesktopCapabilitiesProvider><Preview /></DesktopCapabilitiesProvider></StoreProvider>);
