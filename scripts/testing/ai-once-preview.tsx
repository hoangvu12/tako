// The whole first run as the person sees it, for proving it asks for an AI once: the real WelcomeFlow with a fake
// desktop bridge, signed in, ChatGPT, Claude and Grok connected on this computer (Claude's sign-in stays here).
// ?side=desktop|cloud: this computer's window, or the new cloud's own page; chat: the new cloud's first chat with Dusk
// when nothing came along. ?beat=: the screen to open (a resumed run).
// ?cloud=1: the run picked dusk cloud. Served by scripts/verify-ai-once.ts.
import { createRoot } from "react-dom/client";
import { WelcomeFlow } from "../../apps/web/src/components/onboarding/WelcomeFlow";
import { SimpleHelperIntro } from "../../apps/web/src/components/SimpleHelperIntro";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkinChoice } from "../../apps/web/src/lib/skins";
import { saveWelcomeDraft } from "../../apps/web/src/lib/welcome-draft";
import type { BeatId } from "../../apps/web/src/lib/onboarding";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
setEmailGateDone("skipped");
applySkinChoice("system");
const params = new URLSearchParams(location.search);
const side = params.get("side") ?? "desktop";
saveWelcomeDraft({ beat: (params.get("beat") ?? "welcome") as BeatId, ...(params.get("cloud") === "1" ? { cloud: true as const } : {}) });

const account = { status: "connected", account: { id: "a", email: "sam@example.test", name: "Sam Rivera" },
  entitlement: { plan: params.get("cloud") === "1" ? "pro" : "free", status: params.get("cloud") === "1" ? "active" : "inactive", expiresAt: null, version: 1 },
  clouds: params.get("cloud") === "1" ? [{ id: "c1", primary: true, runsOn: "cloud", status: "setting_up", origin: null }] : [] };
if (side === "desktop") {
  window.duskDesktop = {
    platform: "darwin",
    remoteClient: { active: false },
    getCapabilities: async () => ({ ...initialDesktopCapabilities(), windowChrome: "mac-inset" }),
    onCapabilitiesChanged: () => () => {},
    macPermissions: { status: async () => ({ accessibility: "denied", screen: "denied" }), request: async () => ({ accessibility: "denied", screen: "denied" }) },
    cloudAccount: { state: async () => account, onState: () => () => {}, refresh: async () => account, holdSignIns: async () => ({ outcome: "held" }),
      carriedAis: async () => ({ instanceIds: ["codex", "grok"] }), offer: async () => null, openDashboard: async () => {} },
  } as unknown as typeof window.duskDesktop;
}

function FirstChat() {
  const { state } = useStore();
  const dusk = state.bots.find((bot) => bot.defaultBot) ?? state.bots[0];
  if (!dusk || !state.config) return null;
  return <div className="mx-auto flex min-h-[100dvh] max-w-[720px] flex-col justify-end px-6 py-10">
    <SimpleHelperIntro botId={dusk.id} threadId="preview" message={{ id: "intro", role: "bot", kind: "text", text: "" } as never} answered={false} />
  </div>;
}

createRoot(document.getElementById("root")!).render(
  <StoreProvider><DesktopCapabilitiesProvider>
    {side === "chat" ? <FirstChat /> : <WelcomeFlow onDone={() => { document.body.dataset.firstRunDone = "1"; }} cloudHome={side === "cloud"} />}
  </DesktopCapabilitiesProvider></StoreProvider>,
);
