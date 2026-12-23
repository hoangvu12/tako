import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { installDesktopBots } from "./desktop-bots.mjs";
import { installReloadKeys, isReloadKey } from "./reload-keys.mjs";

const press = (fields = {}) => ({ type: "keyDown", key: "r", meta: true, control: false, alt: false, shift: false, isAutoRepeat: false, ...fields });
const contents = () => { const c = new EventEmitter(); c.reloads = 0; c.reloadIgnoringCache = () => { c.reloads += 1; }; c.isDestroyed = () => false; c.menuHears = true; c.setIgnoreMenuShortcuts = (ignored) => { c.menuHears = !ignored; }; return c; };

test("⌘R and ⌘⇧R are the reload chord on macOS, Ctrl elsewhere", () => {
  assert.equal(isReloadKey(press(), "darwin"), true);
  assert.equal(isReloadKey(press({ shift: true, key: "R" }), "darwin"), true);
  assert.equal(isReloadKey(press({ meta: false, control: true }), "darwin"), false);
  assert.equal(isReloadKey(press({ meta: false, control: true }), "win32"), true);
  assert.equal(isReloadKey(press({ meta: false, control: true, shift: true }), "linux"), true);
  assert.equal(isReloadKey(press({ alt: true }), "darwin"), false);
  assert.equal(isReloadKey(press({ type: "keyUp" }), "darwin"), false);
  assert.equal(isReloadKey(press({ key: "t" }), "darwin"), false);
  assert.equal(isReloadKey(press({ meta: false }), "darwin"), false);
});

test("the press is swallowed and reloads the window's page without cache, once per press", () => {
  const app = new EventEmitter();
  const page = contents(), view = contents();
  const win = { webContents: page, isDestroyed: () => false };
  installReloadKeys({ app, fromContents: () => win, platform: "darwin" });
  app.emit("web-contents-created", {}, page);
  app.emit("web-contents-created", {}, view);
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  page.emit("before-input-event", event, press());
  assert.equal(event.prevented, true);
  assert.equal(page.reloads, 1);
  const held = { prevented: false, preventDefault() { this.prevented = true; } };
  page.emit("before-input-event", held, press({ isAutoRepeat: true }));
  assert.equal(held.prevented, true);
  assert.equal(page.reloads, 1);
  view.emit("before-input-event", { preventDefault() {} }, press({ shift: true }));
  assert.equal(page.reloads, 2);
  assert.equal(view.reloads, 1);
  const other = { prevented: false, preventDefault() { this.prevented = true; } };
  page.emit("before-input-event", other, press({ key: "k" }));
  assert.equal(other.prevented, false);
});

test("a page that holds the keys gets them before reload and the menu do, until it gives them back or another page loads", () => {
  const app = new EventEmitter();
  const page = contents();
  installReloadKeys({ app, fromContents: () => null, platform: "win32" });
  app.emit("web-contents-created", {}, page);
  const reloads = () => { page.reloads = 0; page.emit("before-input-event", { preventDefault() {} }, press({ meta: false, control: true })); return page.reloads === 1; };
  page.emit("ipc-message", {}, "keys:hold", true);
  assert.equal(reloads(), false);
  assert.equal(page.menuHears, false);
  page.emit("ipc-message", {}, "keys:hold", false);
  assert.equal(reloads(), true);
  assert.equal(page.menuHears, true);
  page.emit("ipc-message", {}, "keys:hold", true);
  page.emit("did-navigate");
  assert.equal(reloads(), true);
  assert.equal(page.menuHears, true);
});

test("while a page holds the keys, Ctrl+Q is the page's too, though a bot works here", () => {
  const app = Object.assign(new EventEmitter(), { quits: 0, quit() { this.quits += 1; } });
  const ipcMain = new EventEmitter();
  const page = Object.assign(contents(), { send() {} });
  installReloadKeys({ app, fromContents: () => null, platform: "win32" });
  installDesktopBots({ ipcMain, app, window: () => ({ webContents: page, isDestroyed: () => false }), isLocal: () => true, platform: "win32" });
  app.emit("web-contents-created", {}, page);
  ipcMain.emit("desktop-bots:busy", { sender: page }, ["Echo"]);
  const pageGetsIt = () => {
    const event = { prevented: false, preventDefault() { this.prevented = true; } };
    page.emit("before-input-event", event, press({ key: "q", meta: false, control: true, isAutoRepeat: true }));
    return !event.prevented;
  };
  assert.equal(pageGetsIt(), false);
  page.emit("ipc-message", {}, "keys:hold", true);
  assert.equal(pageGetsIt(), true);
  page.emit("ipc-message", {}, "keys:hold", false);
  assert.equal(pageGetsIt(), false);
});
