import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { installCloudRail, railPlaces } from "./cloud-rail.mjs";

const VPS = "https://bots.example.test", LOCAL = "http://127.0.0.1:8799";
const saved = (activeId = "vps") => ({ activeId, environments: [
  { id: "vps", kind: "remote", name: "Office", origin: VPS, color: "teal" },
  { id: "box", kind: "remote", name: "Box", origin: "https://box.example.test" },
  { id: "lab", kind: "local", name: "Lab", dataDir: "/Users/person/lab" },
] });

test("the list: this computer, then each saved server with its colour, never an address; none with fewer than two places", () => {
  const places = railPlaces({ saved: saved() });
  assert.deepEqual(places, [
    { id: "local", name: "This computer", color: null, kind: "computer", paint: { swatch: null } },
    { id: "vps", name: "Office", color: "teal", kind: "server", paint: { swatch: "green" }, active: true, forget: true },
    { id: "box", name: "Box", color: null, kind: "server", paint: { swatch: null }, forget: true },
  ]);
  assert.doesNotMatch(JSON.stringify(places), /https?:/u);
  assert.deepEqual(railPlaces({ saved: { activeId: "local", environments: [] } }), []);
  assert.deepEqual(railPlaces({ saved: saved(), home: VPS }).map(place => place.id), ["vps", "box"], "this computer's bots moved: it is no place of its own");
});

function rail(over = {}) {
  const handlers = new Map(), opened = [], ran = [], sent = [];
  const w = { trusted: true, lists: true };
  const installed = installCloudRail({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }, guard: handler => handler, trusted: () => w.trusted,
    lists: () => w.lists, places: () => railPlaces({ saved: saved() }), open: id => opened.push(id), makeHome: () => ({ started: true }), forget: async () => {},
    add: { choices: () => ({ link: true, address: false }), run: (...args) => ran.push(args) },
    targets: () => [{ isDestroyed: () => false, send: (channel) => sent.push(`page:${channel}`) }, null,
      { isDestroyed: () => false, send: (channel) => sent.push(`rail:${channel}`) }], ...over });
  return { opened, ran, sent, w, installed, call: (channel, ...args) => handlers.get(channel)({ sender: {} }, ...args) };
}

test("the list's channels: only for this app's pages, a place only by an id main listed, ＋ only its fixed choices", async () => {
  const r = rail();
  assert.deepEqual((await r.call("workspaces:places")).places.map(place => place.id), ["local", "vps", "box"]);
  r.w.lists = false;
  assert.deepEqual(await r.call("workspaces:places"), { places: [], add: { link: false, address: false } }, "a server's page learns nothing");
  assert.throws(() => r.call("workspaces:open", "vps"), /only available/);
  r.w.trusted = false;
  assert.throws(() => r.call("workspaces:add", "link"), /only available/, "no other page adds a place");
  r.w.trusted = true;
  r.w.lists = true;
  r.call("workspaces:open", "vps");
  assert.throws(() => r.call("workspaces:open", "https://evil.example.test"), /isn't here/);
  assert.throws(() => r.call("workspaces:open", "lab"), /isn't here/, "a local environment is the Server menu's, not this list's");
  r.call("workspaces:add", "link");
  r.call("workspaces:add", "link", "  https://bots.example.test/#pair=abc  ");
  r.call("workspaces:add", "link", { href: "https://evil.example.test" });
  r.call("workspaces:add", "link", "x".repeat(5000));
  assert.throws(() => r.call("workspaces:add", "address"), /isn't something/, "not offered here");
  assert.throws(() => r.call("workspaces:add", "javascript:alert(1)"), /isn't something/);
  assert.deepEqual([r.opened, r.ran], [["vps"], [["link"], ["link", "https://bots.example.test/#pair=abc"], ["link"], ["link", "x".repeat(4096)]]],
    "a pasted link reaches main's own Connect dialog trimmed and bounded; anything but text is the clipboard's");
  r.installed.changed(); r.installed.changed();
  assert.deepEqual(r.sent, ["page:workspaces:changed", "rail:workspaces:changed"], "a signal only, once per change");
});

test("a server's page, which gets no list, can still go back to This computer, and only there", () => {
  const r = rail();
  r.w.lists = false;
  r.w.trusted = false;
  r.call("workspaces:open", "local");
  assert.deepEqual(r.opened, ["local"], "This computer opens through main's own switch, from any page of the window");
  assert.throws(() => r.call("workspaces:open", "vps"), /only available/, "no other place opens from a page that has no list");
  assert.deepEqual(r.opened, ["local"]);
});

test("Make … my home: only on a server main offers it for, from this app's page", async () => {
  const offered = new Set(["vps"]), made = [];
  const r = rail({ places: () => railPlaces({ saved: saved(), offers: entry => offered.has(entry.id) }), makeHome: id => { made.push(id); return { started: true }; } });
  assert.deepEqual((await r.call("workspaces:places")).places.filter(place => place.makeHome).map(place => place.id), ["vps"]);
  assert.deepEqual(await r.call("workspaces:make-home", "vps"), { started: true });
  for (const id of ["box", "local", "https://box.example.test", { toString: () => "vps" }]) {
    assert.throws(() => r.call("workspaces:make-home", id), /can't be your bots' home/, String(id));
  }
  assert.deepEqual(made, ["vps"]);
  offered.clear();
  assert.throws(() => r.call("workspaces:make-home", "vps"), /can't be your bots' home/, "no longer offered: refused");
  r.w.lists = false;
  assert.throws(() => r.call("workspaces:make-home", "vps"), /only available/, "any other page: refused");
});

test("Remove from list: main forgets a server it listed, never this computer or one it didn't", async () => {
  const forgotten = [];
  const r = rail({ forget: async (id) => { forgotten.push(id); } });
  assert.deepEqual(await r.call("workspaces:remove", "vps"), { outcome: "removed" });
  for (const id of ["local", "lab", "gone"]) await assert.rejects(r.call("workspaces:remove", id), /isn't here/, id);
  assert.deepEqual(forgotten, ["vps"]);
  assert.deepEqual(await rail({ forget: async () => false }).call("workspaces:remove", "vps"), { outcome: "failed" });
});

const PRELOAD = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
function preload(origin, { activation = false } = {}) {
  let bridge; const invoked = [];
  vm.runInNewContext(PRELOAD, {
    process: { platform: "darwin", argv: [`--dusk-local-origin=${LOCAL}`, "--dusk-company-desktop=1"] },
    location: { origin }, navigator: { userActivation: { isActive: activation } }, TextEncoder, localStorage: { getItem: () => null }, queueMicrotask,
    require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { on() {}, removeListener() {}, send() {}, sendSync: () => null, invoke: (...args) => { invoked.push(args); return Promise.resolve(); } } }),
  });
  return { bridge, invoked };
}

test("a server's page gets the rail's narrow bridge; a circle and ＋ open only from the person's click", async () => {
  const page = preload(VPS);
  assert.deepEqual(Object.keys(page.bridge.workspaces), ["state", "menu", "line", "places", "open", "add", "look", "color", "recolor", "remove", "makeHome", "onChanged", "onSwitching", "handLook", "takeLook", "arrived"]);
  await page.bridge.workspaces.places();
  await assert.rejects(page.bridge.workspaces.open("a"), /Choose a place/);
  await assert.rejects(page.bridge.workspaces.add("link"), /Choose what to add/);
  await assert.rejects(page.bridge.workspaces.color("rose"), /Choose a color/, "a page changes its place's colour only from the person's click");
  await assert.rejects(page.bridge.workspaces.recolor("vps", "rose"), /Choose a color/);
  await assert.rejects(page.bridge.workspaces.remove("old"), /Choose Remove from list/, "Remove from list only from the person's click");
  await assert.rejects(page.bridge.workspaces.makeHome("vps"), /Choose Make my home/, "a move starts only from the person's click");
  await page.bridge.workspaces.look();
  assert.deepEqual(page.invoked.at(-1), ["workspaces:look"]);
  const clicked = preload(VPS, { activation: true });
  await clicked.bridge.workspaces.open({ toString: () => "a" });
  await clicked.bridge.workspaces.add("link");
  await clicked.bridge.workspaces.color("rose");
  await clicked.bridge.workspaces.color(null);
  assert.deepEqual(clicked.invoked, [["workspaces:open", "a"], ["workspaces:add", "link"], ["workspaces:color", "rose"], ["workspaces:color", null]]);
  const local = preload(LOCAL);
  await local.bridge.workspaces.open("a");
  assert.deepEqual(local.invoked, [["workspaces:open", "a"]], "this app's own page needs no click check");
});
