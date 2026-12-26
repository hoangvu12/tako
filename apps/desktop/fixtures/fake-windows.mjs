import { EventEmitter } from "node:events";

/** A stand-in for Electron's BrowserWindow, and the list of windows made with it. */
export function fakeWindows() {
  const windows = [];
  class BrowserWindow {
    constructor(options) {
      this.options = options; this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
      this.destroyed = false; this.visible = false; this.ignore = null; this.sent = []; this.focused = false; this.keys = []; this.inputs = [];
      this.webContents = Object.assign(new EventEmitter(), { send: (channel, payload) => this.sent.push([channel, payload]), setWindowOpenHandler() {}, isDestroyed: () => this.destroyed,
        setBackgroundThrottling() {}, sendInputEvent: (event) => this.inputs.push(event) });
      this.events = new EventEmitter();
      windows.push(this);
    }
    setAlwaysOnTop(_on, level) { this.level = level; }
    setVisibleOnAllWorkspaces(_on, options) { this.workspaces = options; }
    setIgnoreMouseEvents(ignore, options) { this.ignore = { ignore, ...options }; }
    loadURL(url) { this.url = url; queueMicrotask(() => this.webContents.emit("did-finish-load")); return Promise.resolve(); }
    on(event, fn) { this.events.on(event, fn); }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    showInactive() { this.visible = true; }
    focus() { this.focused = true; this.keys.push("focus"); }
    blur() { this.focused = false; this.keys.push("blur"); }
    isFocused() { return this.focused; }
    getBounds() { return this.bounds; }
    setBounds(bounds) { this.bounds = bounds; }
    destroy() { this.destroyed = true; this.events.emit("closed"); }
  }
  return { BrowserWindow, windows };
}
