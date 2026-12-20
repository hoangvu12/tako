// The whole app's first run as the desktop app's own window shows it: the bridge says this is the computer's own
// server, so the welcome looks for other agent apps' bots in the fixture's home.
import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { initialDesktopCapabilities } from "../../apps/web/src/lib/desktop";
import { applySkinChoice, readSkinChoice } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

window.duskDesktop = {
  platform: "darwin",
  remoteClient: { active: false },
  getCapabilities: async () => initialDesktopCapabilities(),
  onCapabilitiesChanged: () => () => {},
} as unknown as typeof window.duskDesktop;
applySkinChoice(readSkinChoice());
createRoot(document.getElementById("root")!).render(<App />);
