const { contextBridge, ipcRenderer } = require("electron");

const listen = (channel) => (cb) => {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

/** The bar's whole bridge: what to show in, a few named asks out. */
contextBridge.exposeInMainWorld("point", {
  onBots: listen("point:bots"),
  onState: listen("point:state"),
  onShake: listen("point:shake"),
  ready: () => ipcRenderer.send("point:ready"),
  /** This state is on screen: the window may move to its place. */
  drawn: () => ipcRenderer.send("point:drawn"),
  pointer: (isOnShape) => ipcRenderer.send("point:pointer", isOnShape === true),
  bot: (botId) => ipcRenderer.send("point:bot", String(botId)),
  /** The key that adds a pick is down, or the one that hides the outlines. */
  held: (keys) => ipcRenderer.send("point:held", { adds: keys?.adds === true, away: keys?.away === true }),
  pointAgain: () => ipcRenderer.send("point:again"),
  send: (text) => ipcRenderer.send("point:send", String(text)),
  act: (act) => ipcRenderer.send("point:act", act),
  openLink: (url) => ipcRenderer.send("point:open-link", String(url)),
  openChat: () => ipcRenderer.send("point:open-chat"),
  close: () => ipcRenderer.send("point:close"),
  /** The chat has shrunk away. */
  gone: () => ipcRenderer.send("point:gone"),
});
