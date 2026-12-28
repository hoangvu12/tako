import { createRoot } from "react-dom/client";
import { Composer } from "../../apps/web/src/components/organisms/composer/Composer";
import { DesktopCapabilitiesProvider } from "../../apps/web/src/components/organisms/app-frame/DesktopCapabilities";
import { standInDictation } from "../../apps/web/src/lib/dictation/stand-in";
import { setLocale } from "../../apps/web/src/lib/i18n";
import { StoreProvider, useStore } from "../../apps/web/src/state/store";
import "../../apps/web/src/styles.css";

setLocale("en");
Object.assign(window, { dictation: standInDictation() });

function Fixture() {
  const { state } = useStore();
  const bot = state.bots.find(candidate => !candidate.hidden);
  return <main className="mx-auto max-w-xl p-4">
    <h1>Dictation with a stand-in for the service: no microphone, no service</h1>
    {bot && <Composer bot={bot} />}
  </main>;
}
const root = createRoot(document.getElementById("root")!);
root.render(<StoreProvider><DesktopCapabilitiesProvider><Fixture /></DesktopCapabilitiesProvider></StoreProvider>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
