// The chat as the app draws it, live against the fixture server, for scripts/testing/stop-feel.e2e.test.ts: the real
// ChatView of the first bot, its transcript and turns coming from the server's own frames, so a reply streams and a Stop
// travels the real path, held on its way out until window.__letStopGo().
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ChatView } from "../../apps/web/src/components/ChatView";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkin, SKINS } from "../../apps/web/src/lib/skins";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
setEmailGateDone("skipped");
const params = new URLSearchParams(location.search);
applySkin(SKINS.find((one) => one.id === params.get("skin"))?.id ?? "grok");
const send = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (String(input instanceof Request ? input.url : input).endsWith("/interrupt")) await new Promise<void>((go) => { Object.assign(window, { __stopIsHeld: true, __letStopGo: go }); });
  return send(input, init);
};
window.takoDesktop = {
  platform: "darwin",
  getCapabilities: async () => initialDesktopCapabilities(),
} as unknown as typeof window.takoDesktop;

function Fixture() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => !candidate.hidden);
  useEffect(() => { if (bot && state.selectedId !== bot.id) dispatch({ type: "select", id: bot.id }); }, [bot?.id, state.selectedId]);
  if (!bot) return null;
  return <div className="flex h-dvh flex-col bg-app text-ink"><div className="min-h-0 flex-1"><ChatView bot={bot} /></div></div>;
}
createRoot(document.getElementById("root")!).render(<DesktopCapabilitiesProvider><StoreProvider><Fixture /></StoreProvider></DesktopCapabilitiesProvider>);
