import fs from "node:fs";
import path from "node:path";

export const HIDDEN_ARG = "--tako-hidden";
const CHOSEN_NAME = "Tako at login";

/** Desktop Entry Exec quoting: the path in double quotes, with ", `, $ and \ escaped. */
const quoted = (value) => `"${value.replace(/["`$\\]/g, (match) => `\\${match}`)}"`;

export function autostartEntry(exec) {
  return ["[Desktop Entry]", "Type=Application", "Name=Tako", `Exec=${quoted(exec)} ${HIDDEN_ARG}`, "NoDisplay=true",
    "X-GNOME-Autostart-enabled=true", ""].join("\n");
}

export function createOpenAtLogin({ app, file, platform = process.platform, env = process.env, home, argv = process.argv, execPath = process.execPath }) {
  const autostart = path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "autostart", "tako.desktop");
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; } catch { return {}; } };
  const store = (fields) => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ ...saved(), ...fields })); } catch {} };
  /** Electron 43.7 on Windows: `openAtLogin` compares the Run entry's arguments with the `args` asked about (none by
   * default), so a `--tako-hidden` entry reads as off; `launchItems` lists the entries that start this executable,
   * each with its name, arguments and whether Task Manager has it enabled. */
  const windowsStartsApp = () => (app.getLoginItemSettings().launchItems ?? []).filter(item => item.enabled !== false);
  const declined = () => saved().declined === true
    || (platform === "win32" && (app.getLoginItemSettings().launchItems ?? []).some(item => item.enabled === false));
  const windowsEntryLeftOnOldExe = () => platform === "win32" && app.isPackaged && saved().declined !== true
    && saved().exe !== execPath && windowsStartsApp().length === 0;
  const login = {
    available: () => app.isPackaged,
    chosen() {
      try {
        if (platform === "linux") return fs.existsSync(autostart);
        if (platform === "win32") return windowsStartsApp().length > 0;
        return app.getLoginItemSettings().openAtLogin === true;
      } catch { return false; }
    },
    choose(on) {
      if (!app.isPackaged) return;
      if (platform === "linux") {
        if (on) {
          fs.mkdirSync(path.dirname(autostart), { recursive: true });
          fs.writeFileSync(autostart, autostartEntry(env.APPIMAGE || execPath));
        } else fs.rmSync(autostart, { force: true });
      } else if (platform === "win32") {
        if (on) app.setLoginItemSettings({ openAtLogin: true, args: [HIDDEN_ARG], name: CHOSEN_NAME });
        else for (const item of windowsStartsApp()) app.setLoginItemSettings({ openAtLogin: false, args: item.args ?? [], name: item.name });
      } else app.setLoginItemSettings({ openAtLogin: on });
      store({ declined: !on, ...(platform === "win32" && on ? { exe: execPath } : {}) });
    },
    settle() {
      let turnedOn = false;
      if (app.isPackaged && saved().defaulted !== true) {
        try {
          if (!declined()) { login.choose(true); turnedOn = true; }
          store({ defaulted: true });
        } catch {}
      } else if (windowsEntryLeftOnOldExe()) {
        try { login.choose(true); } catch {}
      }
      return turnedOn;
    },
    startedHidden() {
      if (platform === "darwin") {
        try { return app.getLoginItemSettings().wasOpenedAtLogin === true; } catch { return false; }
      }
      return argv.includes(HIDDEN_ARG);
    },
  };
  return login;
}

export function installOpenAtLogin({ ipcMain, guard, loginItem, changed }) {
  const state = () => ({ available: loginItem.available(), on: loginItem.chosen() });
  const set = (on) => { if (on === undefined) return state(); loginItem.choose(on === true); const now = state(); changed(now); return now; };
  ipcMain.handle("open-at-login:state", guard("open-at-login:state", state));
  ipcMain.handle("open-at-login:set", guard("open-at-login:set", (_event, on) => set(on)));
  return set;
}
