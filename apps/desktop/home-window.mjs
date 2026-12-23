// This computer's own view in the desktop window. Once its bots moved to a server of the person's own, that view is the
// clean workspace (clean-workspace.mjs), never the frozen copy they moved out of; before that it is this computer's page.
//
// Security: the frozen copy is never shown once its bots moved, and never lifted from here (its automations would run twice).

/** This computer's screen while its server is stopped for a move (apps/server/move-freeze.ts sends every page there). */
export const HOME_SCREEN_PATH = "/home";
const STOPPED = new Set(["freeze", "final", "check"]);

/**
 * @param {{
 *   frozen(): Promise<{ frozen: boolean, cloud?: string, place?: string } | null>,
 *   clean: { active(): boolean, enter(): Promise<boolean>, leave(): Promise<boolean> },
 *   window(): { isDestroyed(): boolean, webContents: { getURL(): string } } | null,
 *   localOrigin(): string,
 *   showLocal(leaving: boolean): unknown,
 *   publish?(view: HomeView): void,
 *   ownMove?(): { phase: string, name: string } | null,
 *   ownAway?(): boolean,
 *   log?(line: string): void,
 * }} deps `frozen()`: this computer's server's freeze marker. `showLocal(leaving)`: the window on this computer's page, or
 * on the saved server it shows; `leaving`: it goes back to this computer's page whatever it shows. `ownMove()`: the move
 * to a server of the person's own under way (own-home-main.mjs); `ownAway()`: that move is done.
 * @typedef {{ screen: "moving", name: string } | { screen: "opening" }} HomeView
 * @typedef {{ state(): Promise<HomeView>, onState(cb: (view: HomeView) => void): () => void, retry(): Promise<HomeView> }} HomeBridge
 */
export function createHomeWindow({ frozen, clean, window, localOrigin, showLocal, publish = () => {}, ownMove = () => null, ownAway = () => false, log = () => {} }) {
  let moved = false, here = false, opens = 0;

  /** @returns {HomeView} */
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
    // A freeze that names no server was made by an earlier version for a cloud this app can no longer open.
    moved = Boolean(marker?.frozen) && (typeof marker.place !== "string" || ownAway());
    if (moved) { if (!(await clean.enter())) log("home: this computer's fresh workspace could not start"); }
    else if (clean.active()) await clean.leave();
    if (token !== opens) return;
    const at = page();
    const onScreen = at?.origin === localOrigin() && at.pathname === HOME_SCREEN_PATH;
    // The stopped server sends every page back to its screen, so the window waits there until the server goes on.
    if (onScreen && marker?.frozen && !clean.active()) { publish(view()); return; }
    return showLocal(!at || onScreen || (here && at.origin !== localOrigin()));
  }

  return {
    show,
    view,
    /** This computer's bots live elsewhere, as last read: its own view is the clean workspace. */
    moved: () => moved,
    /** This computer chosen by the person while their bots live elsewhere: its fresh workspace; throws when it can't start. */
    async openHere() {
      here = true;
      await show();
      if (moved && !clean.active()) { here = false; throw new Error("Takodachi could not start a fresh workspace on this computer."); }
    },
    here: () => here,
    /** `event` came from this computer's page in this window. */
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
