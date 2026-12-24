import { fileURLToPath } from "node:url";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const pointWindows = new WeakSet();
export const isPointWindow = (win) => pointWindows.has(win);

const OVER_EVERYTHING = "pop-up-menu";
const SEE_THROUGH = Object.freeze({
  type: "toolbar", show: false, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false, roundedCorners: false,
  resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
});

export const handleOf = (win) => win.getNativeWindowHandle().readBigUInt64LE().toString();

function open(BrowserWindow, options, { preload, args = [], log, load }) {
  const win = new BrowserWindow({
    ...SEE_THROUGH, ...options,
    webPreferences: { preload: here(preload), additionalArguments: args, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  pointWindows.add(win);
  win.setAlwaysOnTop(true, OVER_EVERYTHING);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.on("render-process-gone", (_event, { reason }) => {
    log(`point window gone: ${reason}`);
    win.destroy();
  });
  load(win).catch((error) => {
    if (win.isDestroyed()) return;
    log(`point window did not load: ${error?.message ?? error}`);
    win.destroy();
  });
  return win;
}

export function openScene({ BrowserWindow, display, log }) {
  return open(BrowserWindow, { ...display.bounds, focusable: false, title: "Takodachi pointer" }, {
    preload: "./scene-preload.cjs", log, load: (scene) => scene.loadFile(here("./scene.html")),
  });
}

export function openBar({ BrowserWindow, url, log }) {
  const win = open(BrowserWindow, { width: 1, height: 1, title: "Takodachi point and chat" }, {
    preload: "./bar-preload.cjs", log, load: (bar) => bar.loadURL(url),
  });
  win.setIgnoreMouseEvents(true, { forward: true });
  return win;
}
