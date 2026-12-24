const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("scene", {
  send: (what, data) => ipcRenderer.send(what, data),
  on: (what, listener) => { ipcRenderer.on(what, (_event, data) => listener(data)); },
});
