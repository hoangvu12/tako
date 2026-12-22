const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("screens", {
  send: (channel, data) => ipcRenderer.send(channel, data),
  on: (channel, listener) => { ipcRenderer.on(channel, (_event, data) => listener(data)); },
});
