const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel) => (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld("point", {
  onBots: listen("point:bots"),
  onState: listen("point:state"),
  onShake: listen("point:shake"),
  ready: () => ipcRenderer.send("point:ready"),
  placeDrawn: () => ipcRenderer.send("point:drawn"),
  pointer: (isOnShape) => ipcRenderer.send("point:pointer", isOnShape === true),
  reach: (part) => ipcRenderer.send("point:reach", part && { x: Number(part.x), y: Number(part.y), width: Number(part.width), height: Number(part.height) }),
  put: (isPut) => ipcRenderer.send("point:put", isPut === true),
  carry: () => ipcRenderer.send("point:carry"),
  keepSize: ({ width, height }) => ipcRenderer.send("point:keep-size", { width, height }),
  bot: (botId) => ipcRenderer.send("point:bot", String(botId)),
  held: (keys) => ipcRenderer.send("point:held", { adds: keys?.adds === true, away: keys?.away === true }),
  pointAgain: () => ipcRenderer.send("point:again"),
  send: ({ id, botId, threadId, text }) => ipcRenderer.invoke("point:send", { id: String(id), botId: String(botId), threadId: String(threadId), text: String(text) }),
  act: (act) => ipcRenderer.send("point:act", act),
  openLink: (url) => ipcRenderer.send("point:open-link", String(url)),
  openChat: () => ipcRenderer.send("point:open-chat"),
  close: () => ipcRenderer.send("point:close"),
  gone: () => ipcRenderer.send("point:gone"),
});
