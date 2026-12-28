import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { SIDEBAR_DENSITY_KEY } from "../../apps/web/src/lib/sidebar-preferences";
import "../../apps/web/src/styles.css";

const params = new URLSearchParams(location.search);
setEmailGateDone("skipped");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
if (params.has("rail")) localStorage.setItem(SIDEBAR_DENSITY_KEY, params.get("rail") === "1" ? "avatars" : "comfortable");
applySkin((params.get("skin") ?? "daylight") as SkinId);
createRoot(document.getElementById("root")!).render(<App><Toasts /></App>);
