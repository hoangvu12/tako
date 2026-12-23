import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { createShortcut } from "../shortcut.mjs";
import { createHelper } from "./helper.mjs";
import { createPicking } from "./picking.mjs";
import { isSameBox, placeBar } from "./placement.mjs";
import { DEFAULT_POINT_KEY, POINT_KEYS } from "./point-keys.mjs";
import { handleOf, openBar, openScene } from "./windows.mjs";

export { isPointWindow } from "./windows.mjs";

const SAME_BOT_WITHIN_MS = 5 * 60_000;
const NAME_STAYS_MS = 2_500;
const SHRINKS_WITHIN_MS = 400;
const DRAWN_WITHIN_MS = 250;
const LONGEST_MESSAGE = 32_000;
const MESSAGES_SHOWN = 40;
const DEFAULT_INK = "#894ef0";
const helperFile = (isPackaged) => isPackaged
  ? path.join(process.resourcesPath, "point-helper.exe")
  : fileURLToPath(new URL("../../../dist-native/point-helper/point-helper.exe", import.meta.url));
const NOT_HERE = Object.freeze({ available: false, enabled: false, key: DEFAULT_POINT_KEY, keys: [], taken: false });

export function installPoint({ ipcMain, BrowserWindow, ambient, page, origin, window: appWindow, reveal, openLink, isPackaged, isDark, log, platform = process.platform }) {
  const isHere = platform === "win32";
  let screen = null, shortcut = null, snapshot = null, bar = null, barUrl = null;
  const scenes = new Map();
  let openings = 0, opening = 0, isPointing = false, isChatting = false, isClosing = false, wasMinimizedHere = false;
  let display = null, place = null, botId = null, lastUsed = null, held = { adds: false, away: false };
  let nameTimer = null, isOverPainted = false, closeTimer = null, drawnTimer = null, sending = Promise.resolve();

  const bots = ambient.connectPointSurface((next) => {
    snapshot = next;
    shortcut?.refresh();
    if (!isSupported()) hide();
    askForBots();
    if (!isSupported()) return;
    if (opening && !bot()) botId = snapshot.main;
    openWindows();
    tellBots();
  });
  const askForBots = () => bots.want(isHere && (opening !== 0 || !pageKnowsPointing()));
  const pageKnowsPointing = () => Boolean(snapshot?.main);
  const isSupported = () => isHere && pageKnowsPointing() && Boolean(screen && origin());
  const bot = () => snapshot?.bots.find(({ id }) => id === botId);
  const word = (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), snapshot?.labels[key] ?? "");

  const helper = createHelper({ command: helperFile(isPackaged), args: [String(process.pid)], log });
  const picking = createPicking({
    helper,
    areaLabel: ({ width, height }) => word("pointArea", { width, height }),
    onChange: tellScenes,
    onPick: () => { moveBar(); hush(); },
    onMiss,
  });

  function openWindows() {
    const url = `${origin()}/ambient.html?surface=point`;
    if (bar && !bar.isDestroyed() && barUrl !== url) bar.destroy();
    if (!bar || bar.isDestroyed()) {
      barUrl = url;
      const win = bar = openBar({ BrowserWindow, url, log });
      win.on("closed", () => { if (bar === win) { bar = null; hide(); } });
      win.on("blur", () => {
        if (!isPointing) return;
        if (!isChatting) return close();
        stopPointing();
        tellBar();
      });
      for (const [channel, take] of Object.entries(FROM_BAR)) win.webContents.ipc.on(channel, (_event, payload) => take(payload));
      win.webContents.ipc.handle("point:send", (_event, text) => send(text));
    }
    openScenes();
  }

  function openScenes() {
    const displays = screen.getAllDisplays();
    for (const [id, scene] of scenes) {
      if (scene.win.isDestroyed() || !displays.some((each) => each.id === id)) { if (!scene.win.isDestroyed()) scene.win.destroy(); scenes.delete(id); }
    }
    for (const each of displays) {
      const known = scenes.get(each.id);
      if (known) { known.display = each; known.win.setBounds(each.bounds); continue; }
      const scene = { display: each, win: openScene({ BrowserWindow, display: each, log }) };
      scenes.set(each.id, scene);
      const toScreen = ({ x, y }) => ({ x: x + scene.display.bounds.x, y: y + scene.display.bounds.y });
      const { ipc } = scene.win.webContents;
      ipc.on("ready", () => { if (isPointing) greet(); });
      ipc.on("move", (_event, at) => { if (isPointing) picking.pointerAt(screen.dipToScreenPoint(toScreen(at))); });
      ipc.on("leave", picking.pointerLeft);
      ipc.on("click", (_event, { adds, ...at }) => { if (isPointing) picking.click(screen.dipToScreenPoint(toScreen(at)), adds); });
      ipc.on("area", (_event, { adds, width, height, ...at }) => { if (isPointing) picking.area(screen.dipToScreenRect(null, { ...toScreen(at), width, height }), adds); });
    }
  }

  const sceneWindows = () => [...scenes.values()].filter(({ win }) => !win.isDestroyed());
  const tellAllScenes = (channel, payload) => { for (const { win } of sceneWindows()) win.webContents.send(channel, payload); };
  const say = (words) => tellAllScenes("say", words);
  const endName = () => { clearTimeout(nameTimer); nameTimer = null; };
  const hush = () => { endName(); tellAllScenes("hush"); };
  function hint() {
    endName();
    say(word(isOverPainted ? "pointBox" : "pointHint"));
  }

  function tellScenes() {
    if (!opening) return;
    const picks = picking.picks(), hover = picking.hover();
    const wasOverPainted = isOverPainted;
    isOverPainted = hover?.found === "window";
    if (!nameTimer && isOverPainted !== wasOverPainted) (isOverPainted ? hint : hush)();
    const shown = [...picks, ...(hover?.box ? [{ ...hover, isHover: true }] : [])].map(({ id, box, app, icon, label, isHover }) => {
      const dip = screen.screenToDipRect(null, box), same = isHover ? picks.find((each) => isSameBox(each.box, box)) : null;
      return { id: same?.id ?? id, isHover, isPicked: Boolean(same), app, icon, label, on: screen.getDisplayMatching(dip), dip };
    });
    for (const { win, display: { id, bounds } } of sceneWindows()) {
      const here = shown.filter(({ on }) => on.id === id).map(({ on: _on, dip, ...thing }) => ({ ...thing, box: { ...dip, x: dip.x - bounds.x, y: dip.y - bounds.y } }));
      win.webContents.send("state", {
        opening, color: bot()?.ink ?? DEFAULT_INK, isDark: isDark(), isAdding: held.adds, isAway: held.away,
        hover: here.find(({ isHover }) => isHover) ?? null, picks: here.filter(({ isHover }) => !isHover), newest: picks.at(-1)?.id ?? null,
      });
    }
  }

  const forBar = (picks) => picks.map(({ id, app, icon, label }) => ({ id, app, icon, label }));
  const tellBots = () => { if (bar && snapshot) bar.webContents.send("point:bots", snapshot); };
  function tellBar() {
    if (!bar) return;
    bar.webContents.send("point:state", {
      opening, isPointing, isChatting, isClosing, isDark: isDark(), botId, place,
      picks: forBar(picking.picks()),
    });
  }

  function moveBar() {
    const newest = picking.picks().at(-1);
    if (isChatting) return tellBar();
    const pick = newest ? screen.screenToDipRect(null, newest.box) : null;
    const before = place;
    display = pick ? screen.getDisplayMatching(pick) : display;
    place = placeBar(display.workArea, pick);
    if (before && !isDeepStrictEqual(before, place)) {
      hideUntilDrawn();
    }
    const isElsewhere = screen.getDisplayMatching(bar.getBounds()).id !== display.id;
    bar.setBounds(place.window);
    // Chromium 150 (Electron 43) on Windows rescales a window's new size once more when it lands on a display of another scale.
    if (isElsewhere) bar.setBounds(place.window);
    tellBar();
  }
  function hideUntilDrawn() {
    bar.setOpacity(0);
    clearTimeout(drawnTimer);
    drawnTimer = setTimeout(showBar, DRAWN_WITHIN_MS);
  }
  function showBar() {
    clearTimeout(drawnTimer);
    if (bar && opening) bar.setOpacity(1);
  }

  function startPointing() {
    isPointing = true;
    held = { adds: false, away: false };
    for (const { win } of sceneWindows()) win.showInactive();
    helper.open([bar, ...sceneWindows().map(({ win }) => win)].map(handleOf));
    greet();
    endName();
    nameTimer = setTimeout(hint, NAME_STAYS_MS);
  }

  function greet() {
    const cursor = screen.getCursorScreenPoint();
    tellScenes();
    for (const { win, display: { bounds } } of sceneWindows()) win.webContents.send("pointer", { x: cursor.x - bounds.x, y: cursor.y - bounds.y });
    say(bot().name);
  }

  function stopPointing() {
    if (!isPointing) return;
    isPointing = isOverPainted = false;
    endName();
    picking.stop();
    helper.closeWhenAnswered();
    // Electron 43 on Windows: an unfocusable window that is shown a second time swallows every mouse press.
    for (const { win } of sceneWindows()) win.destroy();
    openScenes();
  }

  function open(wanted) {
    if (!isSupported() || !snapshot.bots.length) return reveal();
    clearTimeout(closeTimer);
    stopPointing();
    openWindows();
    opening = ++openings;
    isChatting = isClosing = false;
    display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const recent = lastUsed && Date.now() - lastUsed.at < SAME_BOT_WITHIN_MS ? lastUsed.botId : null;
    botId = [wanted, recent, snapshot.main].find((id) => snapshot.bots.some((each) => each.id === id)) ?? snapshot.bots[0].id;
    askForBots();
    place = null;
    moveBar();
    startPointing();
    bar.setOpacity(1);
    bar.show();
    bar.focus();
    bar.moveTop();
  }

  function close() {
    if (!opening || isClosing) return;
    stopPointing();
    if (!isChatting) return hide();
    isClosing = true;
    tellBar();
    closeTimer = setTimeout(hide, SHRINKS_WITHIN_MS);
  }

  function hide() {
    if (!opening) return;
    clearTimeout(closeTimer);
    stopPointing();
    opening = 0;
    isChatting = isClosing = false;
    bots.receive("ambient:viewing", null);
    askForBots();
    if (bar && !bar.isDestroyed()) {
      bar.setIgnoreMouseEvents(true, { forward: true });
      bar.blur();
      bar.hide();
      tellBar();
    }
    if (wasMinimizedHere) appWindow()?.restore();
    wasMinimizedHere = false;
  }

  function onMiss(why) {
    if (why === "window") return say(word("pointBox"));
    if (why === "nothing" && !isChatting) return close();
    say(word(why === "nothing" ? "pointMiss" : why === "refused" ? "pointRefused" : "pointFailed"));
    bar.webContents.send("point:shake");
    moveBar();
  }

  function send(text) {
    const to = bot();
    if (!opening || isClosing || !to || (!text.trim() && !picking.picks().length)) return [];
    isChatting = true;
    lastUsed = { botId, at: Date.now() };
    const handed = picking.takeAllRead();
    stopPointing();
    bots.receive("ambient:viewing", { botId, limit: MESSAGES_SHOWN, written: true });
    tellBar();
    sending = sending.then(async () => {
      const picks = await handed;
      bots.sendToApp("ambient:act", {
        kind: "point", botId: to.id, threadId: to.threadId, text: text.trim().slice(0, LONGEST_MESSAGE) || word("pointAsk"),
        picks: picks.map(({ record, picture }) => ({ record, picture })),
      });
    });
    return handed.then(forBar);
  }

  function choose(id) {
    if (!opening || !snapshot.bots.some((each) => each.id === id)) return;
    botId = id;
    if (isChatting) bots.receive("ambient:viewing", { botId, limit: MESSAGES_SHOWN, written: true });
    tellBar();
    tellScenes();
    if (isPointing) say(bot().name);
  }

  const FROM_BAR = {
    "point:ready": () => { tellBots(); tellBar(); },
    "point:drawn": showBar,
    "point:pointer": (isOnShape) => bar.setIgnoreMouseEvents(isOnShape !== true, { forward: true }),
    "point:bot": choose,
    "point:held": (keys) => {
      if (keys.adds === held.adds && keys.away === held.away) return;
      held = keys;
      tellScenes();
    },
    "point:again": () => { if (opening && !isClosing && !isPointing) { startPointing(); bar.moveTop(); tellBar(); } },
    "point:open-link": openLink,
    "point:act": (act) => bots.receive("ambient:act", act),
    "point:open-chat": () => {
      const { id, threadId } = bot();
      bots.receive("ambient:open", { botId: id, threadId });
      wasMinimizedHere = false;
      close();
    },
    "point:close": close,
    "point:gone": () => { if (isClosing) hide(); },
  };

  const fromApp = (handler) => (event, ...args) => {
    if (event.sender !== page()) throw new Error("only available in this app's window");
    return handler(...args);
  };
  ipcMain.handle("point:shortcut", fromApp(() => shortcut?.state() ?? NOT_HERE));
  ipcMain.handle("point:set-shortcut", fromApp((change) => shortcut?.set(change) ?? NOT_HERE));
  ipcMain.handle("point:start", fromApp((wanted) => {
    if (!isSupported()) return;
    appWindow()?.minimize();
    open(wanted);
    wasMinimizedHere = true;
  }));

  return {
    start({ screen: ready, globalShortcut, prefs }) {
      if (!isHere) return;
      screen = ready;
      const saved = { isOn: prefs.pointShortcut, turn: prefs.setPointShortcut, key: prefs.pointKey, setKey: prefs.setPointKey };
      shortcut = createShortcut({ globalShortcut, keys: POINT_KEYS, saved, available: isSupported, onPress: () => (opening && !isClosing ? close() : open()) });
      for (const event of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(event, () => { hide(); if (isSupported()) openWindows(); });
      askForBots();
    },
    close() {
      shortcut?.close();
      opening = 0;
      picking.stop();
      helper.closeWhenAnswered();
      for (const { win } of sceneWindows()) win.destroy();
      bar?.destroy();
    },
  };
}
