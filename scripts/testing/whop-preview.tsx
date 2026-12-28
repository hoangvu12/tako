import { createRoot } from "react-dom/client";
import { ConnectAppsHost, openConnectApps } from "../../apps/web/src/components/organisms/connect-apps";
import { StoreProvider } from "../../apps/web/src/state/store";
import { applySkin, readSkin } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";

applySkin(readSkin());
createRoot(document.getElementById("root")!).render(<StoreProvider><ConnectAppsHost /></StoreProvider>);
openConnectApps();
