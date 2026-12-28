import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { Toasts } from "../../apps/web/src/components/molecules/Toasts";
import { openStandInCall } from "../../apps/web/src/lib/call/stand-in";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { applySkin } from "../../apps/web/src/lib/skins";
import { useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/font-faces.css";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";
import "../../apps/web/src/styles/desktop-motion.css";

const params = new URLSearchParams(location.search);
const botId = params.get("bot")!;

function OpenThePlace() {
  const { state, dispatch } = useStore();
  const threadId = state.bots.find(({ id }) => id === botId)?.threadId;
  const service = state.config?.voice?.callService, list = state.config?.voice?.speaks?.list;
  useEffect(() => {
    if (!threadId || !service) return;
    dispatch({ type: "select", id: botId });
    if (params.get("view") === "bot") dispatch({ type: "toggleSettings", open: true, botId });
    else {
      dispatch({ type: "toggleSettings", open: false });
      openStandInCall({ botId, threadId }).show({ callId: "shown", phase: service === "local" ? "your-turn" : "quiet", ...(service === "local" ? {} : { service }), picksFrom: list, startedAt: Date.now() });
    }
  }, [threadId, service, list, dispatch]);
  return null;
}

setLocale("en");
setEmailGateDone("skipped");
applySkin("grok-dark");
createRoot(document.getElementById("root")!).render(<App><OpenThePlace /><Toasts /></App>);
