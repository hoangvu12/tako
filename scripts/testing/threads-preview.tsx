import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import { applySkinChoice, readSkinChoice } from "../../apps/web/src/lib/skins";
import { applyChatWidth, readChatWidth } from "../../apps/web/src/lib/chat-width";
import { applyFont, readFont } from "../../apps/web/src/lib/fonts";
import { watchFocusNav } from "../../apps/web/src/lib/focus-nav";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

// This entry point is served only by the disposable verification launcher.
// ?onboarding=1 plays a brand-new install, and a new install opens in Simple mode.
if (!new URLSearchParams(location.search).has("onboarding")) setEmailGateDone("skipped");
if (!new URLSearchParams(location.search).has("grokMovePopup")) localStorage.setItem(GROK_MOVE_NOTICE, "1");
applySkinChoice(readSkinChoice());
applyFont(readFont());
applyChatWidth(readChatWidth());
watchFocusNav();
createRoot(document.getElementById("root")!).render(<App><Toasts /></App>);
