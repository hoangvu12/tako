// Security: the frozen copy is never shown once its bots moved, and never lifted from here (its automations would run twice).

export const HOME_SCREEN_PATH = "/home";
const STOPPED = new Set(["freeze", "final", "check"]);

export function createHomeWindow({ frozen, clean, window, localOrigin, showLocal, publish = () => {}, ownMove = () => null, ownAway = () => false, log = () => {} }) {
  let moved = false, here = false, opens = 0;

  const view = () => {
    const move = ownMove();
    return move && STOPPED.has(move.phase) ? { screen: "moving", name: move.name } : { screen: "opening" };
  };
  const page = () => {
    const win = window();
    try { return win && !win.isDestroyed() ? new URL(win.webContents.getURL()) : null; } catch { return null; }
  };

  async function show() {
    const token = ++opens;
    const marker = await frozen().catch(() => null);
    if (token !== opens) return;
    moved = Boolean(marker?.frozen) && (typeof marker.place !== "string" || ownAway());
    if (moved) { if (!(await clean.enter())) log("home: this computer's fresh workspace could not start"); }
    else if (clean.active()) await clean.leave();
    if (token !== opens) return;
    const at = page();
    const onScreen = at?.origin === localOrigin() && at.pathname === HOME_SCREEN_PATH;
    if (onScreen && marker?.frozen && !clean.active()) { publish(view()); return; }
    return showLocal(!at || onScreen || (here && at.origin !== localOrigin()));
  }

  return {
    show,
    view,
    moved: () => moved,
    async openHere() {
      here = true;
      await show();
      if (moved && !clean.active()) { here = false; throw new Error("Takodachi could not start a fresh workspace on this computer."); }
    },
    here: () => here,
    screenPage(event) {
      const win = window();
      if (!win || win.isDestroyed() || event?.sender !== win.webContents || !event.senderFrame || event.senderFrame !== win.webContents.mainFrame) return false;
      try { return new URL(event.senderFrame.url).origin === localOrigin(); } catch { return false; }
    },
  };
}

export function installHomeWindowIpc({ ipcMain, homeWindow }) {
  const from = (channel, handler) => ipcMain.handle(channel, (event) => {
    if (!homeWindow.screenPage(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler();
  });
  from("home:state", () => homeWindow.view());
  from("home:retry", () => homeWindow.show().then(() => homeWindow.view()));
}
