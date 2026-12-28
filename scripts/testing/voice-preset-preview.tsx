import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import type { ServiceId } from "../../apps/web/src/components/organisms/voice/choose/services";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { watchFocusNav } from "../../apps/web/src/lib/focus-nav";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { openSettings, openVoiceService } from "../../apps/web/src/lib/open-settings";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { rememberItWasRemoved } from "../../apps/web/src/components/organisms/voice/presets/part-list";
import { saveWelcomeDraft } from "../../apps/web/src/lib/welcome-draft";
import { useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";
import "../../apps/web/src/styles/desktop-motion.css";

const params = new URLSearchParams(location.search);
const preset = params.get("preset");
params.getAll("removed").forEach(rememberItWasRemoved);
setLocale(params.get("language") ?? "en");
watchFocusNav();
const firstSetup = params.get("view") === "setup";
if (firstSetup) saveWelcomeDraft({ beat: "voice" });
else setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "grok-dark") as SkinId);
window.takoDesktop ??= { platform: "darwin", app: { version: "0.2.34", ownPage: true }, getCapabilities: async () => initialDesktopCapabilities() } as unknown as typeof window.takoDesktop;

function OpenThePreset() {
  const { state, dispatch } = useStore();
  const [inPlace, setInPlace] = useState(false);
  const [opened, setOpened] = useState(false);
  const config = state.config;
  useEffect(() => {
    if (!config) return;
    if (params.get("answers") === "server") return setInPlace(true);
    let live = true;
    void fetch("/__voice/settings").then((answer) => answer.json()).then((voice) => {
      if (!live) return;
      if (JSON.stringify(config.voice) === JSON.stringify(voice)) setInPlace(true);
      else dispatch({ type: "configStatus", config: { ...config, voice } });
    });
    return () => { live = false; };
  }, [config, dispatch]);
  useEffect(() => {
    if (!inPlace || opened || firstSetup) return;
    setOpened(true);
    dispatch(preset ? openVoiceService(preset as ServiceId) : openSettings("voice"));
  }, [inPlace, opened, dispatch]);
  return inPlace ? <span data-preview-ready="" hidden /> : null;
}

createRoot(document.getElementById("root")!).render(<App><OpenThePreset /><Toasts /></App>);
