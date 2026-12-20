import { createRoot } from "react-dom/client";
import { BrowserPanel } from "../../apps/web/src/components/BrowserPanel";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import { applySkin } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

function Fixture() {
  const { state } = useStore();
  const bot = state.bots[0];
  return <main className="flex h-screen bg-app p-3 sm:p-6">{bot ? <BrowserPanel bot={bot} /> : "Loading isolated fixture…"}</main>;
}
applySkin("midnight");
createRoot(document.getElementById("root")!).render(<StoreProvider><Fixture /></StoreProvider>);
