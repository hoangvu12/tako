const { contextBridge, ipcRenderer } = require("electron");
// Only used by the disposable smoke window, never by the packaged app.
contextBridge.exposeInMainWorld("takoDesktop", {
  platform: process.platform,
  getCapabilities: async () => ({
    host: { platform: process.platform, label: "Fixture", session: "unknown", packaged: true },
    windowChrome: "native",
    dictation: { available: false, engine: "none", onDevice: false },
  }),
  approvals: { setMode: (botId, mode, options) => ipcRenderer.invoke("fixture:thread-approval", botId, mode, options) },
});
