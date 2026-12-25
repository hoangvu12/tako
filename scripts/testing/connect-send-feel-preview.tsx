// For scripts/testing/connect-send-feel.e2e.test.ts. ?view=send: the real ChatView against the fixture server, each
// message POST held until window.__letSendGo(). ?view=connect: Connect an AI, opened by window.__open.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChatView } from "../../apps/web/src/components/ChatView";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { ConnectAiDialog } from "../../apps/web/src/components/onboarding/ConnectAi";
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
  if (init?.method === "POST" && /\/api\/bots\/[^/]+\/messages$/.test(String(input instanceof Request ? input.url : input))) await new Promise<void>((go) => { Object.assign(window, { __sendIsHeld: true, __letSendGo: go }); });
  return send(input, init);
};
window.takoDesktop = {
  platform: "darwin",
  getCapabilities: async () => initialDesktopCapabilities(),
} as unknown as typeof window.takoDesktop;

function SendView() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => !candidate.hidden);
  useEffect(() => { if (bot && state.selectedId !== bot.id) dispatch({ type: "select", id: bot.id }); }, [bot?.id, state.selectedId]);
  if (!bot) return null;
  return <div className="flex h-dvh flex-col bg-app text-ink"><div className="min-h-0 flex-1"><ChatView bot={bot} /></div></div>;
}

function ConnectView() {
  const [open, setOpen] = useState(false);
  useEffect(() => { Object.assign(window, { __open: setOpen }); }, []);
  return open ? <ConnectAiDialog tested={null} start="grok" onClose={() => setOpen(false)} /> : null;
}

createRoot(document.getElementById("root")!).render(
  <DesktopCapabilitiesProvider><StoreProvider>{params.get("view") === "connect" ? <ConnectView /> : <SendView />}</StoreProvider></DesktopCapabilitiesProvider>,
);
