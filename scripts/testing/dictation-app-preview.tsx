import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { standInDictation } from "../../apps/web/src/lib/dictation/stand-in";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { setLocale } from "../../apps/web/src/lib/i18n";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

setLocale("en");
setEmailGateDone("skipped");
Object.assign(window, { dictation: standInDictation() });
createRoot(document.getElementById("root")!).render(<App><Toasts /></App>);
