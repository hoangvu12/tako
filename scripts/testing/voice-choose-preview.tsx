import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/organisms/app-frame/DesktopCapabilities";
import { IntroChips, withVoiceChipShown } from "../../apps/web/src/components/organisms/onboarding/HelperSetup";
import { SettingsModal } from "../../apps/web/src/components/organisms/settings/SettingsModal";
import { CallGear } from "../../apps/web/src/components/organisms/voice/choose/CallGear";
import type { CallLink, CallView } from "../../apps/web/src/lib/call/link";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { watchFocusNav } from "../../apps/web/src/lib/focus-nav";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { openSettings } from "../../apps/web/src/lib/open-settings";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { registerPhoneVoice } from "../../apps/web/src/lib/voice-input/device";
import { saveWelcomeDraft } from "../../apps/web/src/lib/welcome-draft";
import { api, StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";
import "../../apps/web/src/styles/desktop-motion.css";

const params = new URLSearchParams(location.search);
const VIEWS = ["setup", "settings", "bot", "chip", "gear"] as const;
const view = VIEWS.find((one) => one === params.get("view")) ?? "settings";
const inTheWholeApp = view === "setup" || view === "settings" || view === "bot";
const answersComeFromTheServer = params.get("answers") === "server";
setLocale("en");
watchFocusNav();
if (params.get("phone")) {
  const never = () => () => {};
  document.documentElement.dataset.mobileApp = "android";
  registerPhoneVoice({ os: "android", speech: { speechStart: async () => {}, speechStop: async () => {}, onSpeechTranscript: never, onSpeechEnd: never }, secrets: { get: async () => null, set: async () => {}, remove: async () => {} }, openSettings: async () => {} });
}
if (view === "setup") saveWelcomeDraft({ beat: "voice" });
else setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "grok-dark") as SkinId);
window.takoDesktop ??= { platform: "darwin", app: { version: "0.2.34", ownPage: true }, getCapabilities: async () => initialDesktopCapabilities() } as unknown as typeof window.takoDesktop;

function useVoiceOfTheScene(): boolean {
  const { state, dispatch } = useStore();
  const [inPlace, setInPlace] = useState(false);
  const config = state.config;
  useEffect(() => {
    if (!config || answersComeFromTheServer) return;
    let live = true;
    void fetch("/__voice/settings").then((answer) => answer.json()).then((voice) => {
      if (!live) return;
      if (JSON.stringify(config.voice) === JSON.stringify(voice)) setInPlace(true);
      else dispatch({ type: "configStatus", config: { ...config, voice } });
    });
    return () => { live = false; };
  }, [config, dispatch]);
  return answersComeFromTheServer ? Boolean(config) : inPlace;
}

function OpenThePlace() {
  const { state, dispatch } = useStore();
  const loaded = useVoiceOfTheScene();
  const botId = state.bots.find((one) => one.name === params.get("bot"))?.id;
  useEffect(() => {
    if (!loaded) return;
    if (view === "settings") dispatch(openSettings("voice"));
    if (view === "bot" && botId) dispatch({ type: "toggleSettings", open: true, botId });
  }, [loaded, botId, dispatch]);
  return loaded ? <span data-preview-ready="" hidden /> : null;
}

function PieceAlone() {
  const { state } = useStore();
  const config = useVoiceOfTheScene() ? state.config : null;
  const bot = state.bots.find((one) => one.name === params.get("bot"));
  const [moment] = useState({ callId: "preview", presetName: params.get("preset-name") ?? undefined } as CallView);
  const link = { subscribe: () => () => {}, view: () => moment, change: ({ voices, speed, language }: Parameters<CallLink["change"]>[0]) => bot && void api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({
    ...(voices ? { voices } : {}),
    ...(speed !== undefined ? { voiceSpeed: String(speed) } : {}),
    ...(language !== undefined ? { voiceLanguage: language } : {}),
  }) }) } as CallLink;
  return (
    <main data-preview-ready={config ? "" : undefined} className="min-h-[100dvh] bg-app text-ink">
      {config && view === "chip" && <div className="p-10"><IntroChips chips={withVoiceChipShown(["apps", "phone"], !config.voice?.callService && !config.voice?.dictationThrough)} /></div>}
      {config && view === "gear" && bot && <div data-gear-tray="" className="mx-auto mt-24 w-fit max-w-full rounded-[22px] bg-card p-3"><CallGear bot={bot} link={link} /></div>}
      {state.appSettingsOpen && <SettingsModal />}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(inTheWholeApp
  ? <App><OpenThePlace /><Toasts /></App>
  : <StoreProvider><DesktopCapabilitiesProvider><PieceAlone /></DesktopCapabilitiesProvider></StoreProvider>);
