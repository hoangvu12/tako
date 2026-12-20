import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ChatNotice } from "../../apps/web/src/components/ChatErrorBanner";
import { DetailsTab } from "../../apps/web/src/components/bot-panel/DetailsTab";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/DesktopCapabilities";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";

// Served only by scripts/verify-backup-row.ts: the bot panel's Details tab, which has no backup row (backups live on
// Advanced), and the note a send with no AI connected gets. ?view=details|note, ?skin=.
const params = new URLSearchParams(location.search);
setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "daylight") as SkinId);

function Preview() {
  const { state, refreshInstances } = useStore();
  useEffect(() => { void refreshInstances().catch(() => {}); }, [refreshInstances]);
  const bot = state.bots[0];
  if (!bot) return null;
  return (
    <main className={`m-6 flex flex-col gap-6 rounded-2xl bg-panel p-4 ${params.get("view") === "note" ? "w-[600px]" : "w-[380px]"}`} data-preview-ready="">
      {params.get("view") === "note"
        ? <div><ChatNotice notice={{ kind: "note", botName: null, text: "Connect an AI first, so bots can answer.", connect: true }} /></div>
        : <DetailsTab bot={bot} derived={undefined as never} onOpen={() => {}} />}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<StoreProvider><DesktopCapabilitiesProvider><Preview /></DesktopCapabilitiesProvider></StoreProvider>);
