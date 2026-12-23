import { app, desktopCapturer, powerMonitor, screen, session } from "electron";

import { startControl } from "./control.mjs";
import { showWatchedBar } from "./watched-bar.mjs";
import { openPage } from "./window.mjs";

const displays = () => screen.getAllDisplays()
  .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
  .map((display) => ({ id: String(display.id), ...screen.dipToScreenRect(null, display.bounds) }));
const isLocked = () => powerMonitor.getSystemIdleState(1) === "locked";

function captureSession() {
  const own = session.fromPartition("screens");
  own.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === "media"));
  own.setPermissionCheckHandler((_contents, permission) => permission === "media");
  return own;
}

function createScreens({ prefs, log }) {
  let sources = null;
  let encodersListed = null;
  let current = null;

  // Electron 43 on Windows blocks the whole app here, for 3.4 s on one computer, so the answer is kept until the displays change.
  const lookUpSources = () => {
    const looking = desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
    looking.catch(() => { if (sources === looking) sources = null; });
    return (sources = looking);
  };
  const sourceOf = async (displayId) => (await (sources ?? lookUpSources())).find((source) => source.display_id === displayId);
  const askPage = async (question, data) => {
    const win = await openPage("./capture.html", { session: captureSession() });
    try {
      return await new Promise((resolve, reject) => {
        win.webContents.ipc.once(`${question}-done`, (_event, answer) => resolve(answer));
        win.webContents.once("render-process-gone", () => reject(new Error(`The hidden page crashed (${question}).`)));
        win.webContents.send(question, data);
      });
    } finally {
      win.destroy();
    }
  };

  function startWatch({ displayId, viewer }) {
    let page = null;
    let bar = null;
    let control = null;
    let controlled = false;
    let failStart = () => {};
    const watch = { displayId, ended: false, end, displaysChanged, start };

    const tell = (message) => page?.webContents.send("tell", message);
    const area = () => displays().find((display) => display.id === displayId);
    const sayWho = () => bar?.say(`${viewer} is ${controlled ? "controlling" : "watching"} this screen`, { clicksGoThrough: controlled });

    function stopControl() {
      control?.stop();
      control = null;
      controlled = false;
      sayWho();
    }
    function takeControl() {
      if (control || watch.ended) return;
      const own = control = startControl({
        page: page.webContents,
        area: area(),
        onNews(news) {
          if (control !== own || !news.control) return;
          if (news.control === "off") return stopControl();
          controlled = true;
          sayWho();
        },
        onGone: () => { if (control === own) stopControl(); },
      });
    }
    function end(reason) {
      if (watch.ended) return;
      watch.ended = true;
      if (current === watch) current = null;
      stopControl();
      bar?.close();
      bar = null;
      failStart(new Error(`The stream ended before it started: ${reason}`));
      log(`screens: watch ended (${reason})`);
      if (!page || page.isDestroyed()) return;
      const closing = page;
      closing.webContents.ipc.once("finished", () => closing.destroy());
      setTimeout(() => { if (!closing.isDestroyed()) closing.destroy(); }, 1_000);
      closing.webContents.send("finish", reason);
    }
    function displaysChanged() {
      const now = area();
      if (!now) return end("display");
      control?.move(now);
      bar?.place();
      tell({ displays: displays() });
    }

    async function start({ offer, path }) {
      const [source] = await Promise.all([
        sourceOf(displayId),
        openPage("./capture.html", { session: captureSession() }).then((win) => { if (watch.ended) win.destroy(); else page = win; }),
        showWatchedBar({ displayId, onStop: () => end("stopped-there") }).then((shown) => { if (watch.ended) shown.close(); else bar = shown; }),
      ]);
      if (watch.ended) throw new Error("The stream was stopped.");
      if (!source) throw new Error("That screen isn't there any more.");
      sayWho();
      page.webContents.on("render-process-gone", () => end("failed"));
      const { ipc } = page.webContents;
      ipc.on("ended", (_event, reason) => end(reason));
      ipc.on("control", (_event, on) => (on ? takeControl() : stopControl()));
      const answer = await new Promise((resolve, reject) => {
        failStart = reject;
        ipc.once("answer", (_event, sdp) => resolve(sdp));
        ipc.once("failed", (_event, error) => reject(new Error(error)));
        page.webContents.send("watch", { sourceId: source.id, offer, path });
      });
      return { answer };
    }
    return watch;
  }

  const endWatch = (reason) => current?.end(reason);
  const displaysChanged = () => {
    sources = null;
    current?.displaysChanged();
  };
  screen.on("display-added", displaysChanged);
  screen.on("display-removed", displaysChanged);
  screen.on("display-metrics-changed", displaysChanged);
  powerMonitor.on("lock-screen", () => endWatch("locked"));
  powerMonitor.on("suspend", () => endWatch("asleep"));

  const refuseUnlessOpen = () => {
    if (!prefs().screensShared()) throw new Error("This device doesn't share its screen.");
    if (isLocked()) throw new Error("This device is locked.");
  };

  return {
    open({ path }) {
      if (!prefs().screensShared()) return { state: "off", path };
      if (isLocked()) return { state: "locked", path };
      encodersListed ??= askPage("list-encoders").catch((error) => { encodersListed = null; log(`screens: ${error.message}`); });
      return { state: "ready", path, displays: displays() };
    },
    async still({ display }) {
      refuseUnlessOpen();
      const source = await sourceOf(display);
      return { image: source ? await askPage("still", source.id) : null };
    },
    async watch({ display, offer, viewer, path }) {
      refuseUnlessOpen();
      endWatch("replaced");
      const watch = current = startWatch({ displayId: display, viewer });
      log("screens: watch started");
      try {
        return await watch.start({ offer, path });
      } catch (error) {
        watch.end("failed");
        throw error;
      }
    },
    sharing({ on }) {
      if (on !== undefined) prefs().setScreensShared(on);
      if (on === false) endWatch("off");
      return { on: prefs().screensShared() };
    },
  };
}

/** Call before the app is ready: Chromium reads its switches once. */
export function addScreens(commands, { prefs, log }) {
  // Chromium 150 answers mDNS on every network for WebRTC. Windows Firewall then asks the person at this computer about the app,
  // and blocks what comes in to it, the device link included, until they answer.
  app.commandLine.appendSwitch("disable-features", "WebRtcHideLocalIpsWithMdns");
  let screens = null;
  const ready = () => (screens ??= createScreens({ prefs, log }));
  for (const action of ["open", "still", "watch", "sharing"]) commands.add(`screens/${action}`, (input) => ready()[action](input));
}
