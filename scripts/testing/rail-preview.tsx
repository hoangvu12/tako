import { createRoot } from "react-dom/client";
import App from "../../apps/web/src/App";
import { setEmailGateDone } from "../../apps/web/src/lib/email-gate";
import { NOTICES } from "../../apps/web/src/lib/notices";
import { setSidebarDensity, SIDEBAR_WIDTH_KEY, SIMPLE_SIDEBAR_WIDTH_KEY } from "../../apps/web/src/lib/sidebar-preferences";
import { GROK_MOVE_NOTICE } from "../../apps/web/src/lib/notices";
import { applySkin, type SkinId } from "../../apps/web/src/lib/skins";
import "../../apps/web/src/styles.css";
import "../../apps/web/src/styles/overlays.css";
import "../../apps/web/src/styles/motion.css";

// Served only by scripts/verify-window-frame.ts: the real app as a page of the desktop window, with the window's bridge
// answered here. ?skin= picks the skin, ?mode=simple Simple mode, ?density=icons collapses the sidebar to avatars.
// The page is a server the person connected, ?name= its name; ?place=computer is this computer's own page.
// ?platform=win32 is a Windows window, its caption buttons drawn by the app. ?framecolor=today|app paints the frame in
// another colour to compare: the grey it had, or the app's own. ?frame=off is the window with its frame turned off
// (macOS's traffic lights back in the sidebar's corner; Windows' own title bar, as after the app started again).
const params = new URLSearchParams(location.search);
setEmailGateDone("skipped");
localStorage.setItem(GROK_MOVE_NOTICE, "1");
try {
  for (const notice of NOTICES) localStorage.setItem(notice, "1");
  for (const width of [SIDEBAR_WIDTH_KEY, SIMPLE_SIDEBAR_WIDTH_KEY]) localStorage.removeItem(width);
} catch {}
setSidebarDensity(params.get("density") === "icons" ? "icons" : "comfortable");
applySkin((params.get("skin") ?? "midnight") as SkinId);

const FRAME_COLOURS: Record<string, string> = { today: "color-mix(in oklab, var(--color-panel) 93%, var(--color-ink))", app: "var(--color-app)" };
const frameColour = FRAME_COLOURS[params.get("framecolor") ?? ""];
if (frameColour) {
  const paint = document.createElement("style");
  paint.textContent = `html[data-skin], html { --color-frame: ${frameColour} !important; }`;
  document.head.append(paint);
}

const frameOn = params.get("frame") !== "off";
const windows = params.get("platform") === "win32";
const computer = params.get("place") === "computer";
const name = computer ? "This computer" : params.get("name") ?? "Office";
const ok = async () => {};

Object.assign(window, { duskDesktop: {
  platform: windows ? "win32" : "darwin",
  app: { version: "0.1.130", ownPage: computer },
  getCapabilities: async () => ({
    host: windows ? { platform: "win32", label: "Windows", session: "unknown", packaged: true } : { platform: "darwin", label: "macOS", session: "unknown", packaged: true },
    windowChrome: windows ? (frameOn ? "win-caption" : "native") : "mac-inset",
    windowFrame: frameOn,
    screenPreview: { available: false, interaction: "none" }, dictation: { available: false, engine: "none", onDevice: false },
    localComputer: { available: false, support: "unsupported", enabled: false, status: "unavailable" },
  }),
  onCapabilitiesChanged: () => () => {},
  onOpenAppSettings: () => () => {},
  applySkin: ok, setUnreadCount: () => {}, permStatus: async () => ({}),
  workspaces: {
    state: async () => (computer ? { local: true, name } : { local: false, name, origin: "https://office.example.test", color: null }),
    menu: ok, line: async () => null, open: ok, add: ok,
    places: async () => ({ places: [], add: { link: true, address: computer } }),
    onChanged: () => () => {},
    look: async () => ({ name, color: null, swatch: null }),
  },
  windowFrame: { state: async () => ({ on: frameOn, restart: false }), set: async (on: boolean) => ({ on, restart: windows }) },
  ...(windows && frameOn ? { windowControls: { minimize: async () => true, toggleMaximize: async () => true, close: async () => true, state: async () => ({ maximized: false }), onMaximizedChanged: () => () => {} } } : {}),
} });

createRoot(document.getElementById("root")!).render(<App />);

// The macOS window's traffic lights, drawn where the system draws them (apps/desktop/window-chrome.mjs), so the picture
// shows what sits beside them.
if (!windows) {
  const lights = document.createElement("div");
  lights.setAttribute("aria-hidden", "true");
  lights.style.cssText = `position:fixed;left:${frameOn ? 12 : 16}px;top:${frameOn ? 7 : 16}px;display:flex;gap:9px;z-index:100;pointer-events:none`;
  for (const color of ["#ff5f57", "#febc2e", "#28c840"]) {
    const dot = document.createElement("span");
    dot.style.cssText = `width:14px;height:14px;border-radius:50%;background:${color};display:block`;
    lights.append(dot);
  }
  document.body.append(lights);
} else if (!frameOn) {
  // Windows' own title bar is drawn outside the page; this stands in for it, above the page.
  const bar = document.createElement("div");
  bar.setAttribute("aria-hidden", "true");
  const dark = ["midnight", "foundry", "graphite", "dusk", "halloween"].includes(params.get("skin") ?? "midnight");
  bar.style.cssText = `position:fixed;inset:0 0 auto 0;height:31px;display:flex;align-items:center;z-index:100;font:12px "Segoe UI",sans-serif;padding-left:12px;${dark ? "background:#202020;color:#fff" : "background:#f3f3f3;color:#000"}`;
  bar.innerHTML = `<span style="flex:1">Dusk</span>${["\u2013", "\u2610", "\u2715"].map((glyph) => `<span style="width:46px;text-align:center">${glyph}</span>`).join("")}`;
  document.body.append(bar);
  const below = document.createElement("style");
  below.textContent = "html { padding-top: 31px !important; box-sizing: border-box !important; } #root { height: calc(100vh - 31px) !important; }";
  document.head.append(below);
}
