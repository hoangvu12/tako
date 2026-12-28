import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setEmailGateDone("skipped");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
const pepper = new URLSearchParams(location.search).get("bot")!;
localStorage.setItem("tako.rightSide.v1", JSON.stringify({ chats: { [pepper]: { open: true } } }));
window.takoDesktop = { app: { version: "preview", ownPage: false } } as unknown as typeof window.takoDesktop;
const probe = { firstChatAt: null as number | null, mascotAtFirstChat: false, panelAtFirstChat: false };
Object.assign(window, { __panelStartupProbe: probe });
const observer = new MutationObserver(() => {
  if (probe.firstChatAt !== null || !document.querySelector('textarea[aria-label="Message Pepper"]')) return;
  probe.firstChatAt = performance.now();
  probe.panelAtFirstChat = Boolean(document.querySelector('[data-panel-slot="open"]'));
  probe.mascotAtFirstChat = Boolean(document.querySelector('[data-panel-slot="open"] [data-panel-avatar]'));
});
observer.observe(document.getElementById("root")!, { childList: true, subtree: true });
createRoot(document.getElementById("root")!).render(<App><Toasts /></App>);
