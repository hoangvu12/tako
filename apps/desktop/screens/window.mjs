import { fileURLToPath } from "node:url";
import { BrowserWindow } from "electron";

const here = (file) => fileURLToPath(new URL(file, import.meta.url));

export async function openPage(file, { session, signal, ...options }) {
  const win = new BrowserWindow({
    show: false, frame: false, skipTaskbar: true, ...options,
    webPreferences: { preload: here("./window-preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...(session ? { session } : {}) },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  const listens = new Promise((resolve, reject) => {
    win.webContents.ipc.once("listening", resolve);
    win.once("closed", () => reject(new Error("The window closed while it opened.")));
  });
  const destroy = () => { if (!win.isDestroyed()) win.destroy(); };
  signal.addEventListener("abort", destroy);
  try {
    await Promise.all([win.loadFile(here(file)), listens]);
    signal.throwIfAborted();
    return win;
  } catch (error) {
    destroy();
    throw error;
  } finally {
    signal.removeEventListener("abort", destroy);
  }
}
