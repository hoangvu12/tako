import { readFileSync } from "node:fs";
import vm from "node:vm";

export const LOCAL = "http://127.0.0.1:8799";
const PRELOAD = readFileSync(new URL("../preload.cjs", import.meta.url), "utf8");

/** The app's preload in a page of the window, with what it needs of the page: its document, size and zoom. */
export function pageWithPreload(origin, { pathname = "/", activation = false, placePage = false, argv = [`--tako-local-origin=${LOCAL}`] } = {}) {
  const listeners = new Map(), handlers = new Map(), invoked = [];
  const head = { children: [], append(node) { this.children.push(node); node.isConnected = true; } };
  const document = { documentElement: { style: { zoom: "" } }, head, createElement: () => ({ textContent: "", isConnected: false, remove() { head.children.splice(head.children.indexOf(this), 1); this.isConnected = false; } }) };
  const frame = { zoom: 1 }, navigator = { userActivation: { isActive: activation } };
  let bridge = null;
  vm.runInNewContext(PRELOAD, {
    process: { platform: "darwin", argv },
    location: { origin, pathname }, navigator, TextEncoder, localStorage: { getItem: () => null }, queueMicrotask, document,
    window: { addEventListener: (type, listener) => listeners.set(type, listener) },
    require: () => ({ webUtils: {}, webFrame: { getZoomFactor: () => frame.zoom }, contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { on: (channel, handler) => handlers.set(channel, handler), removeListener: (channel, handler) => { if (handlers.get(channel) === handler) handlers.delete(channel); },
        send() {}, sendSync: (channel) => (channel === "place:page" ? placePage : null), invoke: (...args) => { invoked.push(args); return Promise.resolve(); } } }),
  });
  return { head, frame, root: document.documentElement, bridge, invoked, navigator, resize: () => listeners.get("resize")(),
    hear: (channel, ...values) => handlers.get(channel)?.({}, ...values) };
}
