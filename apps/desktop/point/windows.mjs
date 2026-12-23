import { fileURLToPath } from "node:url";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const pointWindows = new WeakSet();
export const isPointWindow = (win) => pointWindows.has(win);

const OVER_EVERYTHING = "pop-up-menu";
// Chromium 150 on Windows takes a window at full opacity for a solid one, even a see-through one. An app built on it stops
// drawing its page, and answering what is in it, while such a window covers it.
const ALMOST_OPAQUE = 254 / 255;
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
  load(win).catch((error) => log(`point window did not load: ${error?.message ?? error}`));
  return win;
}

export function openScene({ BrowserWindow, display, log }) {
  const win = open(BrowserWindow, { ...display.bounds, focusable: false, title: "Takodachi pointer" }, {
    preload: "./scene-preload.cjs", log, load: (scene) => scene.loadFile(here("./scene.html")),
  });
  win.setOpacity(ALMOST_OPAQUE);
  return win;
}

export function openBar({ BrowserWindow, url, log }) {
  const win = open(BrowserWindow, { width: 1, height: 1, title: "Takodachi point and chat" }, {
    preload: "./bar-preload.cjs", log, load: (bar) => bar.loadURL(url),
  });
  win.setIgnoreMouseEvents(true, { forward: true });
  return win;
}
