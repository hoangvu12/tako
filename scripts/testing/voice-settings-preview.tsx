// Settings for voice: the keys page opened at Voice and calls, and Voice input under it, against a fixture server.
// Served only by scripts/testing/voice-settings.e2e.test.ts.
import { createRoot } from "react-dom/client";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { KeysPage } from "../../apps/web/src/components/keys/KeysPage";
import { openKeySettings } from "../../apps/web/src/components/keys/key-focus";
import { VoiceInputSettings } from "../../apps/web/src/components/VoiceInputSettings";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import { StoreProvider } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
setEmailGateDone("skipped");
const params = new URLSearchParams(location.search);
applySkin(SKINS.find((one) => one.id === params.get("skin"))?.id ?? "grok");
window.duskDesktop = {
  platform: "darwin",
  getCapabilities: async () => initialDesktopCapabilities(),
  permOpenSettings: async () => {},
} as unknown as typeof window.duskDesktop;
openKeySettings("deepgram" as never);

const root = createRoot(document.getElementById("root")!);
root.render(
  <StoreProvider><DesktopCapabilitiesProvider>
    <main className="mx-auto flex min-h-[100dvh] max-w-[720px] flex-col gap-6 bg-app p-6">
      <KeysPage />
      {params.has("input") && <VoiceInputSettings />}
    </main>
  </DesktopCapabilitiesProvider></StoreProvider>,
);
