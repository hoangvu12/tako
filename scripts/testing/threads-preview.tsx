import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import { applySkinChoice, readSkinChoice } from "../../apps/web/src/lib/skins";
import { applyChatWidth, readChatWidth } from "../../apps/web/src/lib/chat-width";
import { applyFont, readFont } from "../../apps/web/src/lib/fonts";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

// This entry point is served only by the disposable verification launcher.
// The voice-latency harness opts in with ?takoVoiceProbe=1; the recorder in
// apps/web/src/lib/voice-latency-probe stays inert without this sink.
if (new URLSearchParams(location.search).has("takoVoiceProbe")) {
  (window as typeof window & { __takoVoiceProbe?: unknown[] }).__takoVoiceProbe = [];
}
// ?onboarding=1 plays a brand-new install, and a new install opens in Simple mode.
else if (!new URLSearchParams(location.search).has("onboarding")) setEmailGateDone("skipped");
// Every launch is a new browser, so the once-per-browser Simple mode popup shows only with ?simpleModePrompt=1.
// The same for the once-per-person Move from Grok Bot popup, with ?grokMovePopup=1.
if (!new URLSearchParams(location.search).has("grokMovePopup")) localStorage.setItem(GROK_MOVE_NOTICE, "1");
applySkinChoice(readSkinChoice());
applyFont(readFont());
applyChatWidth(readChatWidth());
createRoot(document.getElementById("root")!).render(<App />);
