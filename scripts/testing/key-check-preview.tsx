import { createRoot } from "react-dom/client";
import { KeyField } from "../../apps/web/src/components/organisms/keys/KeyField";
import { OtherOpenAiCompatServers } from "../../apps/web/src/components/organisms/engines/OpenAiCompatServers";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import { StoreProvider } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";

// Served only by scripts/verify-key-check.ts: the OpenAI-compatible key field (?view=row) and the form that adds
// another server (?view=server), whose checks it photographs. ?skin=.
const params = new URLSearchParams(location.search);
setEmailGateDone("skipped");
applySkin((params.get("skin") ?? "daylight") as SkinId);

createRoot(document.getElementById("root")!).render(
  <StoreProvider>
    <main className="m-6 flex w-[440px] flex-col gap-3 rounded-2xl bg-panel p-4" data-preview-ready="">
      {params.get("view") === "server" ? <OtherOpenAiCompatServers /> : <KeyField id="openaiCompat" />}
    </main>
  </StoreProvider>,
);
