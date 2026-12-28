import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { openStandInCall } from "../../apps/web/src/lib/call/stand-in";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

function HandsTheRunTheStore() {
  const { dispatch } = useStore();
  useEffect(() => {
    Object.assign(window, { callBar: { dispatch, openStandInCall } });
  }, [dispatch]);
  return null;
}

setLocale("en");
setEmailGateDone("skipped");
createRoot(document.getElementById("root")!).render(<App><HandsTheRunTheStore /><Toasts /></App>);
