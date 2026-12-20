import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setEmailGateDone("skipped");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
localStorage.setItem("duskbot.botPanelOpen.v1", "1");
window.duskDesktop = { app: { version: "preview", ownPage: false } } as unknown as typeof window.duskDesktop;
const probe = { firstChatAt: null as number | null, mascotAtFirstChat: false, panelAtFirstChat: false };
Object.assign(window, { __panelStartupProbe: probe });
const observer = new MutationObserver(() => {
  if (probe.firstChatAt !== null || !document.querySelector('textarea[aria-label="Message Pepper"]')) return;
  probe.firstChatAt = performance.now();
  probe.panelAtFirstChat = Boolean(document.querySelector('[data-panel-slot="open"]'));
  probe.mascotAtFirstChat = Boolean(document.querySelector('[data-panel-slot="open"] [data-panel-avatar]'));
});
observer.observe(document.getElementById("root")!, { childList: true, subtree: true });
createRoot(document.getElementById("root")!).render(<App />);
