import "./abort-any";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { productName } from "@/lib/brand";
import { loadPageLanguage } from "@/lib/language-preference";
import { applySkinChoice, readSkinChoice, THEME_SKINS, type SkinChoice } from "@/lib/skins";
import { applyFont, readFont } from "@/lib/fonts";
import { setMotionVars } from "@/lib/motion-speed";
import { applyPhoneChatMotion } from "@/lib/phone-chat-motion";
import { PageBoundary } from "@/components/PageBoundary";
import { watchStaleChunks } from "@/lib/stale-chunks";
import "./styles.css";
import "@/styles/overlays.css";
import "@/styles/motion.css";
import "./mobile.css";
import "./glass.css";
import { installHaptics } from "./haptics";
import { installLiveActivitySetting } from "./live-activity-setting";
import { installSystemMenu } from "@/lib/system-menu";
import { installSystemControls } from "@/lib/system-control";
import { installSystemDialogs } from "@/lib/system-dialog";
import { phoneControlCover } from "./control-cover";
import { followSystemTextSize } from "./text-scale";
import { PlatformContext, type MobilePlatform } from "./platform";
import { ConnectionGate } from "./connection/ConnectionGate";
import { MobileApp } from "./MobileApp";
import { installNativeAbort } from "./transport/native-abort";
import { LAUNCH_FADE_MS, noteLaunchScreenGone, whenContentShown } from "./first-content";
import { startBootReads } from "@/state/boot-reads";

const PHONE_SKINS: readonly SkinChoice[] = ["system", THEME_SKINS.light, THEME_SKINS.dark];

function phoneSkin(params: URLSearchParams): SkinChoice {
  const asked = params.get("scheme");
  if (asked === "dark") return THEME_SKINS.dark;
  if (asked === "light") return THEME_SKINS.light;
  const stored = readSkinChoice();
  return PHONE_SKINS.includes(stored) ? stored : "system";
}

function FirstPaint({ done }: { done: () => void }): null {
  useEffect(() => whenContentShown(done), [done]);
  return null;
}

export function mountMobile(platform: MobilePlatform, firstPaint?: () => void | Promise<void>): void {
  const params = new URLSearchParams(platform.native ? "" : location.search);
  if (params.has("frame")) document.documentElement.dataset.phoneFrame = "";
  if (!platform.native) { watchStaleChunks(); startBootReads(); }
  else installNativeAbort();
  followSystemTextSize(platform);
  if (platform.chrome) document.documentElement.dataset.nativeChrome = "";
  installSystemControls(platform.controls ?? null, phoneControlCover);
  installSystemDialogs(platform.dialogs ?? null);
  const showMenu = platform.showMenu;
  if (showMenu) installSystemMenu((anchor, items) => showMenu({ x: anchor.left, y: anchor.top, width: anchor.width, height: anchor.height }, items));
  document.documentElement.dataset.mobileApp = platform.kind;
  // the app never zooms: webkit's pinch gestures are stopped, a double tap never scales
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
  if (platform.kind === "ios" || params.has("frame")) document.documentElement.dataset.mobileGlass = "";
  applySkinChoice(phoneSkin(params));
  applyFont(readFont());
  setMotionVars(document.documentElement);
  applyPhoneChatMotion(document.documentElement);
  const dark = document.documentElement.dataset.skin === THEME_SKINS.dark;
  platform.setStatusBar?.(dark ? "light" : "dark");
  document.title = productName();
  const launchLeaves = () => { void Promise.resolve(firstPaint?.()).finally(() => setTimeout(noteLaunchScreenGone, LAUNCH_FADE_MS)); };
  if (!firstPaint) noteLaunchScreenGone();
  // the splash's own safety timer (3s) hides it even when nothing paints
  else setTimeout(noteLaunchScreenGone, 3_000 + LAUNCH_FADE_MS);
  void Promise.all([loadPageLanguage(), installHaptics(platform), installLiveActivitySetting(platform)]).then(() => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        {firstPaint ? <FirstPaint done={launchLeaves} /> : null}
        <PageBoundary>
          <PlatformContext value={platform}>
            <ConnectionGate forcePair={params.has("pair")}>
              <MobileApp />
            </ConnectionGate>
          </PlatformContext>
        </PageBoundary>
      </StrictMode>,
    );
  });
}
