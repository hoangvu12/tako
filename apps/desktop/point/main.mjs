import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { feedPointer } from "../pointer-feed.mjs";
import { createShortcut } from "../shortcut.mjs";
import { isSameBox } from "./boxes.mjs";
import { createHelper } from "./helper.mjs";
import { createPicking } from "./picking.mjs";
import { DEFAULT_POINT_KEY, POINT_KEYS } from "./point-keys.mjs";
import { handleOf, openBar, openScene } from "./windows.mjs";

const SAME_BOT_WITHIN_MS = 5 * 60_000;
const NAME_STAYS_MS = 2_500;
const SHRINKS_WITHIN_MS = 400;
const READY_WITHIN_MS = 3_000;
const SETTLED_AFTER_MS = 10_000;
const DRAWN_WITHIN_MS = 250;
const CUT_AFTER_STILL_MS = 700;
const LONGEST_MESSAGE = 32_000;
const MESSAGES_SHOWN = 40;
const DEFAULT_INK = "#894ef0";
const helperFile = (isPackaged) => isPackaged
  ? path.join(process.resourcesPath, "point-helper.exe")
  : fileURLToPath(new URL("../../../dist-native/point-helper/point-helper.exe", import.meta.url));
const NOTHING_SENT = Object.freeze({ picks: [], hasLostPicks: false, isSent: false });
const NOT_HERE = Object.freeze({ available: false, enabled: false, key: DEFAULT_POINT_KEY, keys: [], taken: false });

export function installPoint({ ipcMain, BrowserWindow, ambient, page, origin, window: appWindow, reveal, openLink, isPackaged, isDark, log, platform = process.platform, helperProgram = { command: helperFile(isPackaged), args: [String(process.pid)] } }) {
  const isHere = platform === "win32";
  let screen = null, saved = null, shortcut = null, snapshot = null, bar = null, barUrl = null;
  const scenes = new Map();
  let openings = 0, opening = 0, isPointing = false, isChatting = false, isClosing = false, wasMinimizedHere = false;
  let display = null, covered = null, reach = null, isPut = false, botId = null, threadId = null, lastUsed = null, held = { adds: false, away: false };
  let nameTimer = null, isOverPainted = false, closeTimer = null, drawnTimer = null, readyTimer = null, cutTimer = null, settledTimer = null, sending = Promise.resolve(), anchor = null;
  let stopFeeding = null, isPointerTaken = false;
  let untilClosed = new AbortController(), untilScreensChange = new AbortController(), untilPlaceChanges = new AbortController();

  const bots = ambient.connectPointSurface((next) => {
    snapshot = next && { ...next, bots: next.bots.filter(({ inSidebar }) => inSidebar) };
    shortcut?.refresh();
    if (!isSupported()) leavePlace(); else if (opening && bot()?.threadId !== threadId) hide();
    askForBots();
    if (!isSupported()) return;
    settledTimer ??= setTimeout(startHelperOnce, SETTLED_AFTER_MS);
    openWindows();
    tellBots();
  });
  const askForBots = () => bots.want(isHere && (opening !== 0 || !pageKnowsPointing()));
  const isListed = (id) => Boolean(snapshot?.bots.some((each) => each.id === id));
  const pageKnowsPointing = () => isListed(snapshot?.main);
  const isSupported = () => isHere && pageKnowsPointing() && Boolean(screen && origin());
  const bot = () => snapshot?.bots.find(({ id }) => id === botId);
  const word = (key, values = {}) => Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), snapshot?.labels[key] ?? "");

  const helper = createHelper({ ...helperProgram, log });
  const startHelperOnce = () => { if (!opening && shortcut.state().enabled) void helper.startOnce(); };
  const picking = createPicking({
    helper,
    readsUntil: () => AbortSignal.any([untilClosed, untilScreensChange, untilPlaceChanges].map(({ signal }) => signal)),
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
        if (!isPointing && !readyTimer) return;
        if (!isChatting) return close();
        stopPointing();
        tellBar();
      });
      win.webContents.on("before-input-event", (_event, { type, key, isComposing }) => { if (type === "keyDown" && key === "Escape" && !isComposing) close(); });
      for (const [channel, take] of Object.entries(FROM_BAR)) win.webContents.ipc.on(channel, (_event, payload) => take(payload));
      win.webContents.ipc.handle("point:send", (_event, message) => send(message));
    }
    openScenes();
  }

  function openScenes() {
    const displays = screen.getAllDisplays();
    for (const id of scenes.keys()) {
      if (!displays.some((each) => each.id === id)) closeScene(id);
    }
    for (const each of displays) {
      const known = scenes.get(each.id);
      if (known) { known.display = each; known.win.setBounds(each.bounds); continue; }
      const win = openScene({ BrowserWindow, display: each, log }), scene = { display: each, win, isReady: false };
      scenes.set(each.id, scene);
      win.on("closed", () => {
        if (scenes.get(each.id) !== scene) return;
        scenes.delete(each.id);
        if (isPointing) hide();
      });
      const toScreen = ({ x, y }) => ({ x: x + scene.display.bounds.x, y: y + scene.display.bounds.y });
      const { ipc } = win.webContents;
      ipc.on("ready", () => {
        scene.isReady = true;
        if (!isPointing) return;
        showScenes();
        greet();
      });
      ipc.on("move", (_event, at) => { if (isPointing) picking.pointerAt(screen.dipToScreenPoint(toScreen(at))); });
      ipc.on("leave", picking.pointerLeft);
      ipc.on("click", (_event, { adds, ...at }) => {
        if (!isPointing) return;
        picking.click(screen.dipToScreenPoint(toScreen(at)), adds);
        tellBar();
      });
      ipc.on("area", (_event, { adds, width, height, ...at }) => { if (isPointing) picking.area(screen.dipToScreenRect(null, { ...toScreen(at), width, height }), adds); });
    }
  }

  function closeScene(id) {
    const { win } = scenes.get(id);
    scenes.delete(id);
    win.destroy();
  }
  const closeScenes = () => { for (const id of scenes.keys()) closeScene(id); };
  const sceneWindows = () => [...scenes.values()];
  function showScenes() {
    for (const { win, isReady } of sceneWindows()) if (isReady && !win.isVisible()) win.showInactive();
    bar.moveTop();
  }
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
    const isNameOver = !nameTimer && wasOverPainted && Boolean(hover?.box);
    if (!nameTimer && isOverPainted !== wasOverPainted && !isNameOver) (isOverPainted ? hint : hush)();
    const shown = [...picks, ...(hover?.box ? [{ ...hover, isHover: true }] : [])].map(({ id, box, app, icon, label, isHover }) => {
      const dip = screen.screenToDipRect(null, box), same = isHover ? picks.find((each) => isSameBox(each.box, box)) : null;
      return { id: same?.id ?? id, isHover, isPicked: Boolean(same), app, icon, label, on: screen.getDisplayMatching(dip), dip };
    });
    for (const { win, display: { id, bounds } } of sceneWindows()) {
      const here = shown.filter(({ on }) => on.id === id).map(({ on: _on, dip, ...thing }) => ({ ...thing, box: { ...dip, x: dip.x - bounds.x, y: dip.y - bounds.y } }));
      win.webContents.send("state", {
        opening, color: bot()?.ink ?? DEFAULT_INK, isDark: isDark(), isAdding: held.adds, isAway: held.away, isNameOver,
        hover: here.find(({ isHover }) => isHover) ?? null, picks: here.filter(({ isHover }) => !isHover), newest: picks.at(-1)?.id ?? null,
      });
    }
  }

  const forBar = (picks) => picks.map(({ id, app, icon, label }) => ({ id, app, icon, label }));
  const tellBots = () => { if (bar && snapshot) bar.webContents.send("point:bots", snapshot); };
  function tellBar() {
    if (!bar) return;
    bar.webContents.send("point:state", {
      opening, isPointing: isPointing || Boolean(readyTimer), isChatting, isClosing, isDark: isDark(), botId, chosenSize: saved.pointChatSize(),
      place: display && { work: display.workArea, anchor: anchor && screen.screenToDipRect(null, anchor) },
      picks: forBar(picking.picks()),
    });
  }

  function moveBar() {
    if (isChatting) return tellBar();
    anchor = picking.picks().at(-1)?.box ?? null;
    placeAtAnchor();
  }
  function placeAtAnchor() {
    if (anchor && !isPut) display = screen.getDisplayMatching(screen.screenToDipRect(null, anchor));
    coverDisplay();
  }
  function coverDisplay() {
    cutWhenStill();
    if (!isDeepStrictEqual(covered, display.workArea)) {
      if (covered) hideUntilDrawn();
      covered = display.workArea;
      const isElsewhere = screen.getDisplayMatching(bar.getBounds()).id !== display.id;
      bar.setBounds(covered);
      // Chromium 150 (Electron 43) on Windows rescales a window's new size once more when it lands on a display of another scale.
      if (isElsewhere) bar.setBounds(covered);
    }
    tellBar();
  }
  function cutWhenStill() {
    clearTimeout(cutTimer);
    bar.setShape([]);
    if (reach) cutTimer = setTimeout(() => { if (bar && opening) bar.setShape([reach]); }, CUT_AFTER_STILL_MS);
  }
  function takePointer(next) {
    isPointerTaken = next;
    bar.setIgnoreMouseEvents(!next);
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

  function coverScreens() {
    openScenes();
    showScenes();
    helper.open([bar, ...sceneWindows().map(({ win }) => win)].map(handleOf));
  }

  function startPointing() {
    isPointing = true;
    held = { adds: false, away: false };
    coverScreens();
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
    clearTimeout(readyTimer);
    readyTimer = null;
    if (!isPointing) return;
    isPointing = isOverPainted = false;
    endName();
    picking.stop();
    helper.closeWhenAnswered();
    // Electron 43 on Windows: an unfocusable window that is shown a second time swallows every mouse press.
    closeScenes();
    openScenes();
  }

  function open(wanted) {
    if (!isSupported()) return reveal();
    clearTimeout(closeTimer);
    stopPointing();
    openWindows();
    untilClosed = new AbortController();
    opening = ++openings;
    takePointer(false);
    stopFeeding ??= feedPointer({ win: bar, cursor: () => screen.getCursorScreenPoint(), isListening: () => !isPointerTaken });
    isChatting = isClosing = false;
    display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const recent = lastUsed && Date.now() - lastUsed.at < SAME_BOT_WITHIN_MS ? lastUsed.botId : null;
    takeBot(wanted ?? (isListed(recent) ? recent : snapshot.main));
    askForBots();
    covered = reach = null;
    isPut = false;
    readyTimer = setTimeout(() => {
      log("point bar: not ready");
      bar.destroy();
    }, READY_WITHIN_MS);
    moveBar();
    bar.setOpacity(1);
    bar.show();
    bar.focus();
    bar.moveTop();
  }

  function takeBot(id) {
    botId = id;
    ({ threadId } = bot());
  }

  function dropReads() {
    untilScreensChange.abort();
    untilScreensChange = new AbortController();
  }

  function leavePlace() {
    untilPlaceChanges.abort();
    untilPlaceChanges = new AbortController();
    hide();
  }

  function followScreens() {
    dropReads();
    if (!isSupported()) return;
    if (isPointing) {
      picking.pointerLeft();
      coverScreens();
      tellScenes();
    } else openWindows();
    if (!opening || isClosing) return;
    display = screen.getDisplayMatching(bar.getBounds());
    placeAtAnchor();
  }

  function close() {
    if (!opening || isClosing) return;
    untilClosed.abort();
    shrink();
  }

  function shrink() {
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
    stopFeeding();
    stopFeeding = null;
    if (bar && !bar.isDestroyed()) {
      bar.blur();
      bar.hide();
      tellBar();
    }
    if (wasMinimizedHere) appWindow()?.restore();
    wasMinimizedHere = false;
  }

  function onMiss(why) {
    if (why === "nothing" && !isChatting) return close();
    say(word({ window: "pointBox", nothing: "pointMiss", refused: "pointRefused", failed: "pointFailed" }[why]));
    if (why !== "window") bar.webContents.send("point:shake");
    moveBar();
  }

  function send({ id: sendId, text, ...to }) {
    if (!opening || isClosing) return NOTHING_SENT;
    if (to.botId !== botId || to.threadId !== threadId) {
      hide();
      return NOTHING_SENT;
    }
    const words = text.trim().slice(0, LONGEST_MESSAGE), until = [untilClosed.signal, untilPlaceChanges.signal];
    isChatting = true;
    lastUsed = { botId, at: Date.now() };
    const handed = picking.handOver();
    stopPointing();
    bots.receive("ambient:viewing", { botId, limit: MESSAGES_SHOWN, written: true });
    tellBar();
    const sent = sending.then(async () => {
      const { picks, hasLostPicks } = await handed;
      const isStillThere = snapshot?.bots.some((each) => each.id === to.botId && each.threadId === to.threadId) && !until.some(({ aborted }) => aborted);
      const isSent = Boolean(isStillThere && (words || picks.length));
      if (isSent) {
        bots.sendToApp("ambient:act", {
          kind: "point", ...to, sendId, text: words || word("pointAsk"),
          picks: picks.map(({ record, picture }) => ({ record, picture })),
        });
      }
      return { picks: forBar(picks), hasLostPicks, isSent };
    });
    sending = sent;
    return sent;
  }

  function choose(id) {
    if (!opening || !isListed(id)) return;
    takeBot(id);
    if (isChatting) bots.receive("ambient:viewing", { botId, limit: MESSAGES_SHOWN, written: true });
    tellBar();
    tellScenes();
    if (isPointing) say(bot().name);
  }

  const FROM_BAR = {
    "point:ready": () => { tellBots(); tellBar(); },
    "point:drawn": () => {
      if (readyTimer) {
        clearTimeout(readyTimer);
        readyTimer = null;
        startPointing();
        tellBar();
      }
      showBar();
    },
    "point:pointer": takePointer,
    "point:reach": (part) => {
      reach = part;
      cutWhenStill();
    },
    "point:put": (next) => {
      if (next === isPut) return;
      isPut = next;
      if (opening && !isPut) placeAtAnchor();
    },
    "point:carry": () => {
      const under = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      if (!opening || isClosing || under.id === display.id) return;
      display = under;
      coverDisplay();
    },
    "point:keep-size": (size) => saved.setPointChatSize(size),
    "point:bot": choose,
    "point:held": (keys) => {
      if (keys.adds === held.adds && keys.away === held.away) return;
      held = keys;
      tellScenes();
    },
    "point:again": () => { if (opening && !isClosing && !isPointing) { startPointing(); tellBar(); } },
    "point:open-link": openLink,
    "point:act": (act) => bots.receive("ambient:act", act),
    "point:open-chat": () => {
      if (!opening || isClosing) return;
      bots.receive("ambient:open", { botId, threadId });
      wasMinimizedHere = false;
      shrink();
    },
    "point:close": close,
    "point:gone": () => { if (isClosing) hide(); },
  };

  const fromApp = (handler) => (event, ...args) => {
    if (event.sender !== page()) throw new Error("only available in this app's window");
    return handler(...args);
  };
  ipcMain.handle("point:shortcut", fromApp(() => shortcut?.state() ?? NOT_HERE));
  const setShortcut = (change) => shortcut?.set(change) ?? NOT_HERE;
  ipcMain.handle("point:set-shortcut", fromApp(setShortcut));
  ipcMain.handle("point:start", fromApp((wanted) => {
    if (!isSupported() || !isListed(wanted)) return;
    appWindow()?.minimize();
    open(wanted);
    wasMinimizedHere = true;
  }));

  return {
    setShortcut,
    start({ screen: ready, globalShortcut, powerMonitor, prefs }) {
      if (!isHere) return;
      screen = ready;
      saved = prefs;
      shortcut = createShortcut({ globalShortcut, keys: POINT_KEYS, saved: { isOn: prefs.pointShortcut, turn: prefs.setPointShortcut, key: prefs.pointKey, setKey: prefs.setPointKey }, available: isSupported, onPress: () => (opening && !isClosing ? close() : open()) });
      for (const event of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(event, followScreens);
      for (const event of ["lock-screen", "suspend"]) powerMonitor.on(event, () => { dropReads(); hide(); });
      askForBots();
    },
    close() {
      clearTimeout(settledTimer);
      shortcut?.close();
      leavePlace();
      closeScenes();
      bar?.destroy();
    },
  };
}
