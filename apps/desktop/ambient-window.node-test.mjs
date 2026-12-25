import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createAmbientWindow } from "./ambient-window.mjs";
import { fakeWindows } from "./fixtures/fake-windows.mjs";

const DOCK_AT = { x: 1400, y: 40, width: 112, height: 900 };

test("on linux the dock page hears the pointer over its window, since Electron forwards no moves there", async () => {
  const { BrowserWindow, windows } = fakeWindows();
  let point = { x: 10, y: 10 };
  const dock = createAmbientWindow({ BrowserWindow, surface: "dock", url: () => "http://127.0.0.1:5199/dock", level: "floating",
    platform: "linux", onMessage() {}, hoverKey: false, cursor: () => point, feedEveryMs: 5 });
  dock.place(DOCK_AT);
  await sleep(30);
  const [win] = windows;
  assert.deepEqual(win.inputs, [], "nothing while the pointer is elsewhere");
  point = { x: 1500, y: 300 };
  await sleep(30);
  assert.deepEqual(win.inputs.at(-1), { type: "mouseMove", x: 100, y: 260 });
  win.webContents.emit("ipc-message", {}, "ambient:pointer", true);
  const fed = win.inputs.length;
  await sleep(30);
  assert.equal(win.inputs.length, fed);
  win.webContents.emit("ipc-message", {}, "ambient:pointer", false);
  point = { x: 600, y: 300 };
  await sleep(30);
  assert.equal(win.inputs.filter((event) => event.type === "mouseLeave").length, 0, "the window heard the pointer leave itself");
  point = { x: 1500, y: 300 };
  await sleep(30);
  point = { x: 600, y: 300 };
  await sleep(30);
  assert.equal(win.inputs.at(-1).type, "mouseLeave");
  const total = win.inputs.length;
  dock.close();
  await sleep(30);
  assert.equal(win.inputs.length, total, "a closed dock is not fed");
});

test("macOS and Windows forward the pointer themselves: nothing is fed", async () => {
  for (const platform of ["darwin", "win32"]) {
    const { BrowserWindow, windows } = fakeWindows();
    const dock = createAmbientWindow({ BrowserWindow, surface: "dock", url: () => "http://127.0.0.1:5199/dock", level: "floating",
      platform, onMessage() {}, cursor: () => ({ x: 1500, y: 300 }), feedEveryMs: 5 });
    dock.place(DOCK_AT);
    await sleep(30);
    assert.deepEqual(windows[0].inputs, []);
    dock.close();
  }
});

test("the overlay lets clicks through until its page says the pointer is on its shape, and back once it leaves", async () => {
  for (const [platform, type] of [["darwin", "panel"], ["linux", "toolbar"], ["win32", undefined]]) {
    const { BrowserWindow, windows } = fakeWindows();
    const dock = createAmbientWindow({ BrowserWindow, surface: "dock", url: () => "http://127.0.0.1:5199/dock", level: "floating", platform, onMessage() {}, hoverKey: false, cursor: () => null });
    dock.place(DOCK_AT);
    await sleep(0);
    const [win] = windows;
    assert.equal(win.options.type, type, platform);
    assert.equal(win.options.transparent, true);
    assert.deepEqual(win.ignore, { ignore: true, forward: true }, `${platform} starts click-through`);
    win.webContents.emit("ipc-message", {}, "ambient:pointer", true);
    assert.deepEqual(win.ignore, { ignore: false }, `${platform} takes clicks on its shape`);
    win.webContents.emit("ipc-message", {}, "ambient:pointer", false);
    assert.deepEqual(win.ignore, { ignore: true, forward: true }, `${platform} lets clicks through again`);
    dock.close();
  }
});
