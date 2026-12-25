import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { VoiceChatCard } from "../../apps/web/src/components/bot-panel/DetailsTab";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { IntroChips, withVoiceChipShown } from "../../apps/web/src/components/HelperSetup";
import { WelcomeFlow } from "../../apps/web/src/components/onboarding/WelcomeFlow";
import { SettingsModal } from "../../apps/web/src/components/SettingsModal";
import { CallGear } from "../../apps/web/src/components/voice/choose/CallGear";
import type { CallLink } from "../../apps/web/src/lib/call/link";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { openSettings } from "../../apps/web/src/lib/open-settings";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { api, StoreProvider, useStore, type Bot } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";
import "../../apps/web/src/styles/desktop-motion.css";

const params = new URLSearchParams(location.search);
const VIEWS = ["setup", "settings", "chip", "bot", "gear"] as const;
const view = VIEWS.find((one) => one === params.get("view")) ?? "settings";
setLocale("en");
setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "grok-dark") as SkinId);
window.takoDesktop ??= { platform: "darwin", app: { version: "0.2.34", ownPage: true }, getCapabilities: async () => initialDesktopCapabilities() } as unknown as typeof window.takoDesktop;

function Preview() {
  const { state, dispatch } = useStore();
  const [seeded, setSeeded] = useState(false);
  const config = state.config;
  useEffect(() => {
    if (!config || seeded) return;
    void fetch("/__voice/settings").then((answer) => answer.json()).then((voice) => {
      dispatch({ type: "configStatus", config: { ...config, voice } });
      setSeeded(true);
    });
  }, [config, seeded, dispatch]);
  useEffect(() => { if (view === "settings") dispatch(openSettings("voice")); }, [dispatch]);
  const bot = state.bots.find((one) => one.name === params.get("bot"));
  const patch = (changed: Partial<Bot>) => bot && dispatch({ type: "updateBot", botId: bot.id, patch: changed });
  const link = { change: ({ voice, speed, language }: Parameters<CallLink["change"]>[0]) => bot && void api(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({
    ...(voice !== undefined && config?.voice?.callService && config.voice.callService !== "local" ? { voices: { [config.voice.callService]: voice } } : {}),
    ...(speed !== undefined ? { voiceSpeed: String(speed) } : {}),
    ...(language !== undefined ? { voiceLanguage: language } : {}),
  }) }) } as CallLink;
  return (
    <main data-preview-ready={seeded ? "" : undefined} className="min-h-[100dvh] bg-app text-ink">
      {seeded && view === "setup" && <WelcomeFlow bot={null} initialBeat="voice" replay onDone={() => document.body.setAttribute("data-setup-done", "")} />}
      {seeded && view === "chip" && <div className="p-10"><IntroChips chips={withVoiceChipShown(["apps", "phone"], !config?.voice?.callService && !config?.voice?.dictationService)} /></div>}
      {seeded && view === "bot" && bot && <div data-bot-tab="" className="mx-auto w-[624px] pt-24"><VoiceChatCard bot={bot} patch={patch as never} /></div>}
      {seeded && view === "gear" && bot && <div data-gear-tray="" className="mx-auto mt-24 w-fit rounded-[22px] bg-card p-3"><CallGear bot={bot} link={link} /></div>}
      {state.appSettingsOpen && <SettingsModal />}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<StoreProvider><DesktopCapabilitiesProvider><Preview /></DesktopCapabilitiesProvider></StoreProvider>);
