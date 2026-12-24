// This app's small page (`/rail`) in a view of its own over the window, up only while it holds the accounts sheet: it
// covers the window, transparent but for the sheet, whichever place's page the window shows. The window has no rail of
// places; no place's page ever reads the list of places or accounts this page is given.

export const CHROME_RAIL_PATH = "/rail";

/** Chromium's net::ERR_ABORTED: a load replaced by another, not a page that failed. */
const ABORTED = -3;

/**
 * @param {{
 *   createView: (options: object) => any,
 *   preload: string,
 *   args: () => string[],
 *   url: () => string,
 *   log?: (line: string) => void,
 * }} deps `url()`: the sheet's page on this app's own server; `args()`: the preload's arguments, as the window's own page
 * gets them.
 */
export function createChromeRail({ createView, preload, args, url, log = () => {} }) {
  let view = null, win = null, shown = false, held = false;
  // The sheet's page didn't load (this app's server was restarting): it loads again at the next refresh.
  let unloaded = false;
  const alive = () => Boolean(win && !win.isDestroyed());
  const layout = () => {
    if (!view || !shown || !alive()) return;
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 0, width, height });
  };
  const page = () => (alive() && !win.webContents.isDestroyed() ? win.webContents : null);
  const load = (contents) => { void contents.loadURL(url()).catch((error) => log(`chrome rail: ${error?.message ?? error}`)); };
  const ensureView = () => {
    if (view) return view;
    view = createView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload, additionalArguments: args() } });
    view.setBackgroundColor?.("#00000000");
    const contents = view.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    const stay = (event, target) => { if (target !== url()) event.preventDefault(); };
    contents.on("will-navigate", stay);
    contents.on("will-redirect", stay);
    contents.on("render-process-gone", () => { log("chrome rail: its page went away; loading it again"); void contents.loadURL(url()).catch(() => {}); });
    // Only a load's failing says so: the error page that replaces it finishes loading too.
    contents.on("did-fail-load", (_event, code, _description, _url, mainFrame) => { if (mainFrame && code !== ABORTED) unloaded = true; });
    load(contents);
    return view;
  };
  const rail = {
    /** The window the sheet goes over: its size sizes the sheet. */
    attach(next) {
      win = next;
      shown = false; held = false;
      win.on("resize", layout);
      win.once("closed", () => {
        if (view && !view.webContents.isDestroyed()) view.webContents.close?.({ waitForBeforeUnload: false });
        view = null; win = null; shown = false; held = false;
      });
    },
    /** Up while the sheet is held open, over the whole window; gone otherwise. */
    refresh() {
      const on = alive() && held;
      if (view && unloaded && on) { unloaded = false; load(view.webContents); }
      if (on === shown) { layout(); return; }
      shown = on;
      if (on) {
        win.contentView.addChildView(ensureView());
        layout();
      } else if (view) win.contentView.removeChildView(view);
    },
    /** The accounts sheet, shown on this page over the page in the window. */
    holdOpen(on) {
      held = on === true;
      rail.refresh();
    },
    /** The sheet is open: the keyboard goes with it, and back to the page once it closes. */
    expand(on) {
      if (on === true && shown) view?.webContents.focus();
      else page()?.focus?.();
    },
    /** This page asks (never a place's page). */
    owns: (event) => Boolean(view && event?.sender === view.webContents && event.senderFrame === view.webContents.mainFrame),
    shown: () => shown,
    install(ipcMain) {
      ipcMain.handle("rail:expand", (event, on) => {
        if (!rail.owns(event)) throw new Error("rail:expand is only available to the window's sheet page");
        rail.expand(on === true);
      });
    },
    /** Tells this page something (the accounts changed, the skin of the page in the window). */
    send(channel, ...values) {
      if (view && !view.webContents.isDestroyed()) view.webContents.send(channel, ...values);
    },
  };
  return rail;
}
