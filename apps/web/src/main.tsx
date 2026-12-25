import { installTrailCapture } from "./lib/trail";
import { watchStaleChunks } from "./lib/stale-chunks";
import { WindowDragStrip } from "./components/DesktopCapabilities";
import { StrictMode, useLayoutEffect } from "react";
import { HOLD_ID } from "./lib/switch-hold-key";
import { createRoot } from "react-dom/client";
import {
  BROWSER_SIGN_IN_FAILED, previewBrowserSignIn, readSessionState, SERVICE_TRUST_REASON, takeBrowserSignInFromLocation, takePairingCodeFromLocation,
} from "./lib/session";
import { productName } from "./lib/brand";
import { PAGES_WITHOUT_THE_APP } from "./lib/pages-without-the-app";
import { loadPageLanguage } from "./lib/language-preference";
import { applySkinChoice, readSkinChoice } from "./lib/skins";
import { applyChatWidth, readChatWidth } from "./lib/chat-width";
import { setMotionVars } from "./lib/motion-speed";
import { applyDesktopMotion } from "./lib/desktop-motion";
import { applyFont, readFont } from "./lib/fonts";
import { forgetComposio } from "./lib/composio-clean-up";
import { startSyncedPrefs } from "./lib/synced-prefs";
import { watchKeysForElsewhere } from "./lib/keys-elsewhere";
import { watchFocusNav } from "./lib/focus-nav";
import { watchComposerFocus } from "./lib/composer-focus";
import { BrowserSignInPage } from "./pair/BrowserSignInPage";
import { PairPage } from "./pair/PairPage";
import { DesktopRefused } from "./pair/DesktopRefused";
import { recoverDesktopOwner } from "./lib/desktop-owner";
import { ReconnectScreen } from "./components/ReconnectScreen";
import { PageBoundary } from "./components/PageBoundary";
import { startBootReads } from "./state/boot-reads";
import { endedBeforeReload, forgetEndedSession, SESSION_ENDED_REASON } from "./lib/session-ended";
import "./font-faces.css";
import "./styles.css";
import "./styles/overlays.css";
import "./styles/motion.css";
import "./styles/desktop-motion.css";

watchKeysForElsewhere();
watchStaleChunks();
forgetComposio();

// Before first paint.
applySkinChoice(readSkinChoice());
applyFont(readFont());
applyChatWidth(readChatWidth());
setMotionVars(document.documentElement);
applyDesktopMotion(document.documentElement);
watchFocusNav();
watchComposerFocus();

// The app is its own chunk, so these pages don't parse it. Everywhere else its fetch starts now, alongside the session
// read, instead of after it. A failed fetch renders as a throw, so PageBoundary offers a reload.
if (!PAGES_WITHOUT_THE_APP.has(location.pathname)) startBootReads();
const loadApp = () => import("./App").catch((error: unknown) => ({ default: (): never => { throw error; } }));
const appPage = PAGES_WITHOUT_THE_APP.has(location.pathname) ? null : loadApp();

async function chooseRoot(): Promise<React.ReactNode> {
  const reconnect = window.takoDesktop?.reconnect;
  if (location.pathname === "/reconnect" && reconnect) return <ReconnectScreen bridge={reconnect} />;
  if (location.pathname === "/pair") {
    const signIn = takeBrowserSignInFromLocation();
    if (signIn) {
      const preview = await previewBrowserSignIn(signIn);
      return preview ? <BrowserSignInPage credential={signIn} owner={preview.owner} /> : <PairPage initialCode={null} reason={BROWSER_SIGN_IN_FAILED} />;
    }
    return <PairPage initialCode={takePairingCodeFromLocation()} />;
  }
  let session = await readSessionState();
  if (session.kind === "unauthenticated" && window.takoDesktop?.ownerResync) {
    const recovered = await recoverDesktopOwner(window.takoDesktop);
    if (recovered === "refused") return <><WindowDragStrip /><DesktopRefused relaunch={window.takoDesktop.relaunch} /></>;
    if (recovered !== "pair") session = recovered;
  }
  if (session.kind === "unauthenticated") {
    return <PairPage initialCode={null} reason={endedBeforeReload() ? SESSION_ENDED_REASON : session.error} />;
  }
  forgetEndedSession();
  if (session.kind === "loopback" && session.trust === "service") return <PairPage initialCode={null} reason={SERVICE_TRUST_REASON} />;
  if (location.pathname === "/desktop-viewer") {
    const { DesktopViewer } = await import("./components/DesktopViewer");
    return <DesktopViewer />;
  }
  startSyncedPrefs();
  void import("./lib/sealed-send").then(({ saveServerIdentityIfMissing }) => saveServerIdentityIfMissing()).catch(() => {});
  const { default: App } = await (appPage ?? loadApp());
  return <App />;
}

/** The mascot apps/web/src/switch-hold.ts painted goes in the commit that brings the page, before it paints. */
function SwitchHoldGone() {
  useLayoutEffect(() => { document.getElementById(HOLD_ID)?.remove(); }, []);
  return null;
}

document.title = productName();
void Promise.all([chooseRoot(), loadPageLanguage()]).then(([root]) => {
  installTrailCapture();
  createRoot(document.getElementById("root")!).render(<StrictMode><SwitchHoldGone /><PageBoundary>{root}</PageBoundary></StrictMode>);
});
