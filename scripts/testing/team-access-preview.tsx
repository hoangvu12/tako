// The whole app as one person of a Team Cloud sees it: scripts/verify-team-bot-access.ts sends every request as them.
// ?mode=simple|advanced and ?skin= pick the mode and the skin.
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import { applySkinChoice, SKIN_IDS, type SkinId } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";

const params = new URLSearchParams(location.search);
const skin = params.get("skin") ?? "daylight";
setEmailGateDone("skipped");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
applySkinChoice(SKIN_IDS.includes(skin as SkinId) ? (skin as SkinId) : "daylight");
createRoot(document.getElementById("root")!).render(<App />);
