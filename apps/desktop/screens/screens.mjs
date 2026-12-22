import { desktopCapturer, powerMonitor, screen, session } from "electron";

import { startControlHelper } from "./control-helper.mjs";
import { showWatchedBar } from "./watched-bar.mjs";
import { openPage } from "./window.mjs";

const STILL = { width: 48, height: 27 };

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

  const lookUpSources = () => {
    const looking = desktopCapturer.getSources({ types: ["screen"], thumbnailSize: STILL });
    looking.catch(() => { if (sources === looking) sources = null; });
    return (sources = looking);
  };
  const sourceOf = async (displayId, looking = sources ?? lookUpSources()) => (await looking).find((source) => source.display_id === displayId);
  const listEncoders = async () => {
    const win = await openPage("./capture.html", { session: captureSession() });
    await new Promise((resolve) => {
      win.webContents.ipc.once("encoders-listed", resolve);
      win.webContents.send("list-encoders");
    });
    win.destroy();
  };

  function startWatch({ displayId, viewer }) {
    let page = null;
    let bar = null;
    let helper = null;
    let controlled = false;
    let failStart = () => {};
    const watch = { displayId, ended: false, end, displaysChanged, start };

    const tell = (message) => page?.webContents.send("tell", message);
    const area = () => displays().find((display) => display.id === displayId);
    const sayWho = () => {
      bar?.say(controlled ? `${viewer} is controlling this screen` : `${viewer} is watching this screen`);
      bar?.letClicksThrough(controlled);
    };

    function stopControl(because) {
      if (!helper) return;
      helper.stop();
      helper = null;
      controlled = false;
      tell({ control: "off", ...(because ? { because } : {}) });
      sayWho();
    }
    function startControl() {
      if (helper) return;
      helper = startControlHelper({
        area: area(),
        onNews(news) {
          if (news === "ready") {
            controlled = true;
            tell({ control: "on" });
            sayWho();
          } else if (news === "person") stopControl("person");
          else if (news === "gone") stopControl("failed");
          else if (news === "allowed") tell({ refused: null });
          else if (news.startsWith("refused ")) tell({ refused: news.slice("refused ".length) });
        },
      });
    }
    function end(reason) {
      if (watch.ended) return;
      watch.ended = true;
      if (current === watch) current = null;
      stopControl();
      bar?.close();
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
      helper?.move(now);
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
      ipc.on("viewer-message", (_event, message) => {
        if (message.control === true) startControl();
        else if (message.control === false) stopControl();
        else if (message.input && controlled) helper.act(message.input);
      });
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
      lookUpSources();
      encodersListed ??= listEncoders().catch((error) => { encodersListed = null; log(`screens: ${error.message}`); });
      return { state: "ready", path, displays: displays() };
    },
    async still({ display }) {
      refuseUnlessOpen();
      const source = await sourceOf(display);
      return { image: source && !source.thumbnail.isEmpty() ? source.thumbnail.toDataURL() : null };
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

export function addScreens(commands, { prefs, log }) {
  let screens = null;
  const ready = () => (screens ??= createScreens({ prefs, log }));
  for (const action of ["open", "still", "watch", "sharing"]) commands.add(`screens/${action}`, (input) => ready()[action](input));
}
