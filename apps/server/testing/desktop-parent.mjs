// The desktop app's private parent port, for a server a test or the launcher's desktop mode starts as if Electron had:
// the server runs as Electron's utility process, and only what the app itself would send crosses.
// DUSK_TEST_DESKTOP_OWNER_TOKEN (with DUSK_DESKTOP_PARENT=1): the test's owner capability.
// DUSK_TEST_DESKTOP_CUA_CONNECTION: a file holding the app's driver record; the app hands it to its own server, and again
// each time the file changes, as the real app does each time its driver changes.
import { readFileSync, unwatchFile, watchFile } from "node:fs";
import { join } from "node:path";

import { createDesktopCommands } from "../../desktop/desktop-commands.mjs";
import { createOpenAtLogin, installOpenAtLogin } from "../../desktop/open-at-login.mjs";

const token = process.env.DUSK_TEST_DESKTOP_OWNER_TOKEN;
const cuaFile = process.env.DUSK_TEST_DESKTOP_CUA_CONNECTION;
const appDir = process.env.DUSK_TEST_DESKTOP_APP;
delete process.env.DUSK_TEST_DESKTOP_OWNER_TOKEN;
delete process.env.DUSK_TEST_DESKTOP_CUA_CONNECTION;
delete process.env.DUSK_TEST_DESKTOP_APP;

function packagedLinuxAppWithOpenAtLogin(dir) {
  const commands = createDesktopCommands({ isCurrent: () => true });
  const app = { isPackaged: true, getLoginItemSettings: () => ({}), setLoginItemSettings() {} };
  const loginItem = createOpenAtLogin({ app, file: join(dir, "open-at-login.json"), platform: "linux", env: { XDG_CONFIG_HOME: dir }, home: dir, execPath: "/opt/dusk/dusk" });
  const setOpenAtLogin = installOpenAtLogin({ ipcMain: { handle() {} }, guard: (_channel, handler) => handler, loginItem, changed() {} });
  commands.add("open-at-login", ({ on }) => setOpenAtLogin(on));
  return commands;
}

const cuaGrant = () => {
  let connection = null;
  try {
    connection = JSON.parse(readFileSync(cuaFile, "utf8"));
  } catch {}
  return { type: "duskbot:local-computer", connection };
};

if (token || cuaFile || appDir) {
  const listeners = [];
  const app = appDir ? packagedLinuxAppWithOpenAtLogin(appDir) : null;
  const server = { postMessage: (message) => queueMicrotask(() => { for (const listener of listeners) listener({ data: message }); }) };
  if (cuaFile) {
    watchFile(cuaFile, { interval: 25, persistent: false }, () => {
      const grant = cuaGrant();
      for (const listener of listeners) listener({ data: grant });
    });
    process.once("exit", () => unwatchFile(cuaFile));
  }
  Object.defineProperty(process, "parentPort", {
    value: {
      on(event, listener) {
        if (event !== "message") return;
        listeners.push(listener);
        if (listeners.length > 1) return;
        const waiting = [
          ...(token ? [{ type: "duskbot:desktop-mutation-token", token }] : []),
          { type: "duskbot:saved-secrets-key", unavailable: true },
          ...(cuaFile ? [cuaGrant()] : []),
        ];
        setImmediate(() => { for (const data of waiting) for (const heard of listeners) heard({ data }); });
      },
      postMessage(message) { app?.receive(server, message); },
    },
  });
}
