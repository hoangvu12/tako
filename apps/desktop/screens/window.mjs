import { fileURLToPath } from "node:url";
import { BrowserWindow } from "electron";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));

/** A window of this folder, resolved once its page listens. */
export async function openPage(file, { session, ...options } = {}) {
  const win = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, ...options,
    webPreferences: { preload: here("./window-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...(session ? { session } : {}) },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  const listens = new Promise((resolve, reject) => {
    win.webContents.ipc.once("loaded", resolve);
    win.once("closed", () => reject(new Error("The window closed while it opened.")));
  });
  await Promise.all([win.loadFile(here(file)), listens]);
  return win;
}
