// The desktop app's private parent port, for a server a test or the launcher's desktop mode starts as if Electron had:
// the server runs as Electron's utility process, and only what the app itself would send crosses.
// DUSK_TEST_DESKTOP_OWNER_TOKEN (with DUSK_DESKTOP_PARENT=1): the test's owner capability.
// DUSK_TEST_DESKTOP_CUA_CONNECTION: a file holding the app's driver record; the app hands it to its own server, and again
// each time the file changes, as the real app does each time its driver changes.
// DUSK_TEST_DESKTOP_COMPUTER_USE=1: the app shows bots at work on this computer. In <data folder>/stand-in-app, told.jsonl is
// what it was told, a reason written to `stop` ("pressed" is the person's Stop) ends what bots do there, and while `locked`
// exists the computer is locked.
// The person's default browser is Chrome, or the program whose path is in `default-browser`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, unwatchFile, watchFile } from "node:fs";
import { join } from "node:path";

import { COMPUTER_USE_STOPPED, createDesktopCommands } from "../../desktop/desktop-commands.mjs";
import { createOpenAtLogin, installOpenAtLogin } from "../../desktop/open-at-login.mjs";

const token = process.env.DUSK_TEST_DESKTOP_OWNER_TOKEN;
const cuaFile = process.env.DUSK_TEST_DESKTOP_CUA_CONNECTION;
const appDir = process.env.DUSK_TEST_DESKTOP_APP;
const showsComputerUse = process.env.DUSK_TEST_DESKTOP_COMPUTER_USE === "1";
delete process.env.DUSK_TEST_DESKTOP_OWNER_TOKEN;
delete process.env.DUSK_TEST_DESKTOP_CUA_CONNECTION;
delete process.env.DUSK_TEST_DESKTOP_APP;
delete process.env.DUSK_TEST_DESKTOP_COMPUTER_USE;

function packagedLinuxAppWithOpenAtLogin(dir) {
  const commands = createDesktopCommands({ isCurrent: () => true });
  const app = { isPackaged: true, getLoginItemSettings: () => ({}), setLoginItemSettings() {} };
  const loginItem = createOpenAtLogin({ app, file: join(dir, "open-at-login.json"), platform: "linux", env: { XDG_CONFIG_HOME: dir }, home: dir, execPath: "/opt/dusk/dusk" });
  const setOpenAtLogin = installOpenAtLogin({ ipcMain: { handle() {} }, guard: (_channel, handler) => handler, loginItem, changed() {} });
  commands.add("open-at-login", ({ on }) => setOpenAtLogin(on));
  return commands;
}

function appThatShowsComputerUse(post) {
  const folder = join(process.env.DUSK_DATA_DIR, "stand-in-app");
  const locked = () => existsSync(join(folder, "locked"));
  const commands = createDesktopCommands({ isCurrent: () => true });
  const shown = new Set();
  const told = (command, answer) => commands.add(`computer-use/${command}`, (input) => {
    appendFileSync(join(folder, "told.jsonl"), `${JSON.stringify({ [command]: input })}\n`);
    return answer(input);
  });
  mkdirSync(folder, { recursive: true });
  told("state", () => ({ unavailable: locked() ? "locked" : null }));
  const defaultBrowser = join(folder, "default-browser");
  commands.add("computer-use/default-browser", () => ({ program: existsSync(defaultBrowser) ? readFileSync(defaultBrowser, "utf8") : "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" }));
  told("begin", ({ chat }) => {
    shown.add(chat);
    return locked() ? "locked" : "go";
  });
  told("end", () => null);
  told("done", ({ chat }) => { shown.delete(chat); });
  const stop = join(folder, "stop");
  watchFile(stop, { interval: 25, persistent: false }, (now) => {
    if (!now.size) return;
    post({ type: COMPUTER_USE_STOPPED, chats: [...shown], why: readFileSync(stop, "utf8") });
    shown.clear();
  });
  return commands;
}

const cuaGrant = () => {
  let connection = null;
  try {
    connection = JSON.parse(readFileSync(cuaFile, "utf8"));
  } catch {}
  return { type: "duskbot:local-computer", connection };
};

if (token || cuaFile || appDir || showsComputerUse) {
  const listeners = [];
  const server = { postMessage: (message) => queueMicrotask(() => { for (const listener of listeners) listener({ data: message }); }) };
  const app = appDir ? packagedLinuxAppWithOpenAtLogin(appDir) : showsComputerUse ? appThatShowsComputerUse(server.postMessage) : null;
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
