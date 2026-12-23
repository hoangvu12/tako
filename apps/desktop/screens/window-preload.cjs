const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("screens", {
  send: (channel, data) => ipcRenderer.send(channel, data),
  on: (channel, listener) => { ipcRenderer.on(channel, (_event, data) => listener(data)); },
});
// A port can't cross contextBridge, only a window message.
ipcRenderer.on("control-port", (event) => window.postMessage("control-port", "*", event.ports));
