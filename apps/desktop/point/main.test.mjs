import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { installAmbient } from "../ambient-main.mjs";
import { installPoint } from "./main.mjs";

const HELPER = fileURLToPath(new URL("../fixtures/point-helper.mjs", import.meta.url));
const SLOW = { x: 620, y: 110, adds: false }, NOTHING_THERE = { x: 20, y: 110, adds: false };
const NOVA = { id: "nova", threadId: "t1", name: "Nova", inSidebar: true }, QUILL = { id: "quill", threadId: "t2", name: "Quill", inSidebar: true };
const ORIGIN = "http://127.0.0.1:5199";
let windows, page, publish, press, startPointingAt, powerMonitor, point, ambient;

class FakeWindow extends EventEmitter {
  constructor({ x = 0, y = 0, width, height }) {
    super();
    Object.assign(this, { bounds: { x, y, width, height }, isShown: false, isGone: false, received: [], asked: new Map() });
    const ipc = Object.assign(new EventEmitter(), { handle: (channel, answer) => this.asked.set(channel, answer) });
    this.webContents = Object.assign(new EventEmitter(), { ipc, setWindowOpenHandler() {}, send: (channel, payload) => this.received.push([channel, payload]) });
    windows.push(this);
  }
  loadURL() { return Promise.resolve(); }
  loadFile() { this.isScene = true; return Promise.resolve(); }
  setAlwaysOnTop() {} setIgnoreMouseEvents() {} setOpacity() {} moveTop() {} focus() {} blur() {}
  show() { this.isShown = true; }
  showInactive() { this.isShown = true; }
  hide() { this.isShown = false; }
  isVisible() { return this.isShown; }
  isDestroyed() { return this.isGone; }
  getBounds() { return this.bounds; }
  setBounds(bounds) { this.bounds = bounds; }
  getNativeWindowHandle() { return Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]); }
  destroy() {
    this.isGone = true;
    this.isShown = false;
    this.emit("closed");
  }
  says(channel, payload) { this.webContents.ipc.emit(channel, {}, payload); }
}

const bar = () => windows.findLast((win) => !win.isScene && !win.isGone), scene = () => windows.findLast((win) => win.isScene && !win.isGone);
const shown = () => windows.filter((win) => win.isShown).map((win) => (win.isScene ? "scene" : "bar"));
const isOpen = () => bar().received.findLast(([channel]) => channel === "point:state")[1].opening !== 0;
const acts = () => page.sent.filter(([channel]) => channel === "ambient:act").map(([, act]) => act);
const send = (message) => bar().asked.get("point:send")({}, { id: "s1", botId: NOVA.id, threadId: NOVA.threadId, text: "What is this?", ...message });
const settled = () => new Promise((resolve) => setTimeout(resolve, 50));
const escape = () => bar().webContents.emit("before-input-event", {}, { type: "keyDown", key: "Escape", isComposing: false });
function open() {
  press();
  scene().says("ready");
  bar().says("point:drawn");
}

beforeEach(() => {
  windows = [];
  const handlers = new Map(), listeners = new Map();
  const ipcMain = { handle: (channel, answer) => handlers.set(channel, answer), on: (channel, listener) => listeners.set(channel, listener) };
  page = Object.assign(new EventEmitter(), { sent: [], send(...said) { this.sent.push(said); }, isDestroyed: () => false, getURL: () => `${ORIGIN}/` });
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const same = (_window, box) => box;
  const screen = Object.assign(new EventEmitter(), {
    getAllDisplays: () => [display], getPrimaryDisplay: () => display, getDisplayMatching: () => display, getDisplayNearestPoint: () => display,
    getCursorScreenPoint: () => ({ x: 20, y: 110 }), dipToScreenPoint: (at) => at, dipToScreenRect: same, screenToDipRect: same,
  });
  powerMonitor = new EventEmitter();
  const app = { ipcMain, BrowserWindow: FakeWindow, page: () => page, origin: () => ORIGIN, reveal() {}, log() {}, platform: "win32" };
  ambient = installAmbient({ ...app, file: { read: () => null, write() {} }, openChat() {}, trace: null });
  point = installPoint({ ...app, ambient, window: () => null, openLink() {}, isPackaged: false, isDark: () => false, helperProgram: { command: process.execPath, args: [HELPER] } });
  ambient.start(screen);
  const globalShortcut = { register: (_keys, onPress) => { press = onPress; return true; }, unregister() {} };
  point.start({ screen, globalShortcut, powerMonitor, prefs: { pointShortcut: () => true, setPointShortcut() {}, pointKey: () => "alt-space", setPointKey() {} } });
  publish = (bots) => listeners.get("ambient:publish")({ sender: page }, { bots, labels: {}, lang: "en", main: bots[0]?.id });
  startPointingAt = (botId) => handlers.get("point:start")({ sender: page }, botId);
  publish([NOVA, QUILL]);
});
afterEach(() => { point.close(); ambient.close(); vi.useRealTimers(); });

it("sends what was clicked to the bot on show, once it is read", async () => {
  open();
  scene().says("click", SLOW);
  expect(await send()).toMatchObject({ picks: [{ label: "Slow" }], hasLostPicks: false, isSent: true });
  await settled();
  expect(acts()).toMatchObject([{ kind: "point", botId: "nova", threadId: "t1", sendId: "s1", text: "What is this?", picks: [{ record: { label: "Slow" } }] }]);
});

it("asks a bot nothing when no words were typed and nothing pointed at could be read", async () => {
  open();
  scene().says("click", NOTHING_THERE);
  expect(await send({ text: "" })).toEqual({ picks: [], hasLostPicks: true, isSent: false });
  await settled();
  expect(acts()).toEqual([]);
});

it.each([
  ["the window goes to another place", () => { page.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false }); publish([NOVA, QUILL]); }],
  ["the person signs out", () => publish([])],
  ["the chat it was for is replaced", () => publish([{ ...NOVA, threadId: "t9" }, QUILL])],
  ["Escape is pressed", () => escape()],
  ["the screen is locked", () => powerMonitor.emit("lock-screen")],
  ["the computer sleeps", () => powerMonitor.emit("suspend")],
])("throws a message away whose picture is still being read when %s", async (_when, happens) => {
  open();
  scene().says("click", SLOW);
  const sent = send();
  happens();
  await sent;
  await settled();
  expect(acts()).toEqual([]);
});

it("closes when the bot on show goes away, and takes no message for another bot than that one", async () => {
  open();
  publish([QUILL]);
  expect(isOpen()).toBe(false);
  publish([NOVA, QUILL]);
  open();
  expect(await send({ botId: QUILL.id, threadId: QUILL.threadId })).toMatchObject({ isSent: false });
  await settled();
  expect(isOpen()).toBe(false);
  expect(acts()).toEqual([]);
});

it("opens for the bot asked for, and not at all for one outside the sidebar", () => {
  publish([NOVA, QUILL, { id: "ghost", threadId: "t3", name: "Ghost" }]);
  startPointingAt("ghost");
  expect(shown()).toEqual([]);
  startPointingAt("quill");
  expect(bar().received.findLast(([channel]) => channel === "point:state")[1]).toMatchObject({ botId: "quill" });
});

it("catches no clicks before its bar is drawn, nor when the bar never is", () => {
  vi.useFakeTimers();
  press();
  scene().says("ready");
  expect(shown()).toEqual(["bar"]);
  vi.advanceTimersByTime(5_000);
  expect(shown()).toEqual([]);
  press();
  escape();
  expect(shown()).toEqual([]);
});

it.each([["scene", scene], ["bar", bar]])("takes everything away when its %s crashes", (_which, win) => {
  open();
  expect(shown().toSorted()).toEqual(["bar", "scene"]);
  win().webContents.emit("render-process-gone", {}, { reason: "crashed" });
  expect(shown()).toEqual([]);
});
