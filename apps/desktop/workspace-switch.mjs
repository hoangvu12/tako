export const HANDED_LOOK_MS = 20_000;
const WORD = /^[a-z]{1,16}$/;
const PAINT = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%/]{1,40}\))$/i;

export function handedLook(value) {
  if (!value || typeof value !== "object") return null;
  const { color, mood, elapsed, ink, ground } = value;
  if (![color, mood].every((word) => typeof word === "string" && WORD.test(word))) return null;
  if (typeof elapsed !== "number" || !Number.isFinite(elapsed) || elapsed < 0) return null;
  const paint = (one) => typeof one === "string" && PAINT.test(one.trim());
  return { color, mood, elapsed: Math.min(elapsed, HANDED_LOOK_MS), ...(paint(ink) && paint(ground) ? { ink: ink.trim(), ground: ground.trim() } : {}) };
}

export function createWorkspaceSwitch({ window, now = Date.now, log = () => {} }) {
  let depth = 0, navigated = false, watched = null, handed = null, arrivedAt = null;
  const onNavigation = (details) => { if (details?.isMainFrame !== false && details?.isSameDocument !== true) { navigated = true; arrivedAt = now(); } };
  const tell = (win, on) => {
    try { win.webContents.send("workspaces:switching", on); } catch (error) { log(`switch: could not tell the page (${error?.message ?? error})`); }
  };
  const live = () => { const win = window(); return win && !win.isDestroyed() ? win : null; };

  return {
    async around(action) {
      const win = depth === 0 ? live() : null;
      if (depth === 0) {
        navigated = false;
        watched = win?.webContents ?? null;
        watched?.on("did-start-navigation", onNavigation);
        if (win) tell(win, true);
      }
      depth += 1;
      try { return await action(); } finally {
        depth -= 1;
        if (depth === 0) {
          watched?.removeListener("did-start-navigation", onNavigation);
          const same = live();
          if (!navigated) handed = null;
          if (same && same.webContents === watched && !navigated) tell(same, false);
          watched = null;
        }
      }
    },
    hand(value) {
      const look = handedLook(value);
      handed = look ? { look, at: now() } : null;
    },
    take() {
      const was = handed;
      handed = null;
      if (!was) return null;
      const age = now() - was.at;
      if (age < 0 || age > HANDED_LOOK_MS) return null;
      return { ...was.look, elapsed: Math.min(HANDED_LOOK_MS, was.look.elapsed + age) };
    },
    arrived() {
      if (arrivedAt === null) return false;
      const age = now() - arrivedAt;
      return age >= 0 && age <= HANDED_LOOK_MS;
    },
  };
}

export function installWorkspaceSwitchIpc({ ipcMain, workspaceSwitch, window }) {
  const ours = (event) => { const win = window(); return Boolean(win && !win.isDestroyed() && event?.sender === win.webContents); };
  ipcMain.on("workspaces:switch-look", (event, value) => { if (ours(event)) workspaceSwitch.hand(value); });
  ipcMain.on("workspaces:switch-look-take", (event) => { event.returnValue = ours(event) ? workspaceSwitch.take() : null; });
  ipcMain.on("workspaces:switch-arrived", (event) => { event.returnValue = ours(event) && workspaceSwitch.arrived(); });
}
