import { app, desktopCapturer, powerMonitor, screen, session } from "electron";

import { openBar } from "./bar-window.mjs";
import { startControl } from "./control.mjs";
import { openPage } from "./window.mjs";

const PAGE_ANSWERS_WITHIN_MS = 10_000;
const WATCH_ARRIVES_WITHIN_MS = 60_000;

const displays = () => screen.getAllDisplays()
  .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
  .map((display) => ({ id: String(display.id), ...screen.dipToScreenRect(null, display.bounds) }));
const isLocked = () => powerMonitor.getSystemIdleState(1) === "locked";

function captureSession() {
  const own = session.fromPartition("screens");
  own.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === "display-capture"));
  own.setPermissionCheckHandler((_contents, permission) => permission === "media");
  return own;
}

function createScreens({ prefs, log }) {
  let sources = null;
  let encodersListed = null;
  let current = null;
  let revoked = new AbortController();
  let previousReleased = Promise.resolve();
  const stoppedBeforeTheyCame = new Set();

  // Electron 43 on Windows blocks the whole app here, for 3.4 s on one computer, so the answer is kept until the displays change.
  const lookUpSources = () => {
    const looking = desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
    looking.catch(() => { if (sources === looking) sources = null; });
    return (sources = looking);
  };
  const sourceOf = async (displayId) => (await (sources ?? lookUpSources())).find((source) => source.display_id === displayId);
  const askPage = async (question, data, allowed = revoked.signal) => {
    const signal = AbortSignal.any([allowed, AbortSignal.timeout(PAGE_ANSWERS_WITHIN_MS)]);
    const win = await openPage("./capture.html", { session: captureSession(), signal });
    try {
      return await new Promise((resolve, reject) => {
        win.webContents.ipc.once("answered", (_event, { answer, error }) => (error ? reject(new Error(error)) : resolve(answer)));
        win.webContents.once("render-process-gone", () => reject(new Error(`The hidden page crashed (${question}).`)));
        signal.addEventListener("abort", () => reject(signal.reason));
        win.webContents.send(question, data);
      });
    } finally {
      win.destroy();
    }
  };

  function startWatch({ id, displayId, viewer }) {
    let page = null;
    let bar = null;
    let control = null;
    let controlWanted = false;
    let controlled = false;
    const over = new AbortController();
    const watch = { id, ended: false, end, displaysChanged, start };

    const tell = (message) => page?.webContents.send("tell", message);
    const area = () => displays().find((display) => display.id === displayId);
    function sayWho() {
      bar?.show(`${viewer} is ${controlled ? "controlling" : "watching"} this screen`);
      bar?.letClicksThrough(controlled);
    }

    function stopControl() {
      controlWanted = false;
      if (!control) return;
      previousReleased = control.everythingReleased;
      control.stop();
      control = null;
      controlled = false;
      sayWho();
    }
    async function takeControl() {
      controlWanted = true;
      await previousReleased;
      if (!controlWanted || control || watch.ended) return;
      const own = control = startControl({
        page: page.webContents,
        area: area(),
        onNews(news) {
          if (control !== own || !news.control) return;
          if (news.control === "off") return stopControl();
          controlled = true;
          sayWho();
        },
        onGone() {
          if (control !== own) return;
          stopControl();
          page.webContents.send("control-gone");
        },
      });
    }
    function end(reason) {
      if (watch.ended) return;
      watch.ended = true;
      if (current === watch) current = null;
      stopControl();
      bar?.close();
      bar = null;
      over.abort(new Error(`The stream ended before it started: ${reason}`));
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
      tell({ displays: displays() });
    }

    async function start({ offer, path }) {
      const { signal } = over;
      const stopThere = () => end("stopped-there");
      const late = setTimeout(() => end("failed"), PAGE_ANSWERS_WITHIN_MS);
      signal.addEventListener("abort", () => clearTimeout(late));
      const [source] = await Promise.all([
        sourceOf(displayId),
        openPage("./capture.html", { session: captureSession(), signal }).then((win) => { page = win; }),
        openBar("./bar.html", { signal, display: () => screen.getAllDisplays().find(({ id }) => String(id) === displayId), onStop: stopThere, onGone: stopThere }).then((shown) => { bar = shown; }),
      ]);
      signal.throwIfAborted();
      if (!source) throw new Error("That screen isn't there any more.");
      sayWho();
      page.webContents.on("render-process-gone", () => end("failed"));
      const { ipc } = page.webContents;
      ipc.on("ended", (_event, reason) => end(reason));
      ipc.on("control", (_event, on) => (on ? takeControl() : stopControl()));
      const answer = await new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        ipc.once("answer", (_event, sdp) => resolve(sdp));
        ipc.once("failed", (_event, error) => reject(new Error(error)));
        page.webContents.send("watch", { sourceId: source.id, offer, path });
      });
      clearTimeout(late);
      return { answer };
    }
    return watch;
  }

  const endWatch = (reason) => current?.end(reason);
  const endEverything = (reason) => {
    endWatch(reason);
    revoked.abort(new Error(`No picture any more: ${reason}`));
    revoked = new AbortController();
  };
  const displaysChanged = () => {
    sources = null;
    current?.displaysChanged();
  };
  screen.on("display-added", displaysChanged);
  screen.on("display-removed", displaysChanged);
  screen.on("display-metrics-changed", displaysChanged);
  powerMonitor.on("lock-screen", () => endEverything("locked"));
  powerMonitor.on("suspend", () => endEverything("asleep"));
  app.on("before-quit", () => endEverything("app-closed"));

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
      const allowed = revoked.signal;
      const source = await sourceOf(display);
      allowed.throwIfAborted();
      return { image: source ? await askPage("still", source.id, allowed) : null };
    },
    async watch({ id, display, offer, viewer, path }) {
      refuseUnlessOpen();
      if (stoppedBeforeTheyCame.delete(id)) throw new Error("The viewer stopped this stream already.");
      endWatch("replaced");
      const watch = current = startWatch({ id, displayId: display, viewer });
      log("screens: watch started");
      try {
        return await watch.start({ offer, path });
      } catch (error) {
        watch.end("failed");
        throw error;
      }
    },
    stop({ id }) {
      if (current?.id === id) current.end("viewer");
      else {
        stoppedBeforeTheyCame.add(id);
        setTimeout(() => stoppedBeforeTheyCame.delete(id), WATCH_ARRIVES_WITHIN_MS);
      }
      return {};
    },
    sharing({ on }) {
      const saved = on === undefined || prefs().setScreensShared(on);
      if (on === false) endEverything("off");
      return { on: prefs().screensShared(), saved };
    },
  };
}

/** Call before the app is ready: Chromium reads its switches once. */
export function addScreens(commands, { prefs, log }) {
  // Chromium 150 answers mDNS on every network for WebRTC. Windows Firewall then asks the person at this computer about the app,
  // and blocks what comes in to it, the device link included, until they answer.
  app.commandLine.appendSwitch("disable-features", "WebRtcHideLocalIpsWithMdns");
  // With that off, a page outside the app's own window could read this computer's local addresses through WebRTC.
  app.on("web-contents-created", (_event, contents) => {
    if (contents.session !== session.defaultSession && contents.session !== session.fromPartition("screens")) contents.setWebRTCIPHandlingPolicy("default_public_interface_only");
  });
  let screens = null;
  const ready = () => (screens ??= createScreens({ prefs, log }));
  for (const action of ["open", "still", "watch", "stop", "sharing"]) commands.add(`screens/${action}`, (input) => ready()[action](input));
}
