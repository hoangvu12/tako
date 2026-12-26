// The desktop app's private parent port, for a server a test or the launcher's desktop mode starts as if Electron had:
// the server runs as Electron's utility process, and only what the app itself would send crosses.
// TAKO_TEST_DESKTOP_OWNER_TOKEN (with TAKO_DESKTOP_PARENT=1): the test's owner capability.
// TAKO_TEST_DESKTOP_COMPUTER_USE=1: the app shows bots at work on this computer. In <data folder>/stand-in-app, told.jsonl is
// what it was told, a reason written to `stop` ("pressed" is the person's Stop) ends what bots do there, and while `locked`
// exists the computer is locked.
// The person's default browser is Chrome, or the program whose path is in `default-browser`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, watchFile } from "node:fs";
import { join } from "node:path";

import { COMPUTER_USE_STOPPED, createDesktopCommands } from "../../desktop/desktop-commands.mjs";
import { createOpenAtLogin, installOpenAtLogin } from "../../desktop/open-at-login.mjs";

const token = process.env.TAKO_TEST_DESKTOP_OWNER_TOKEN;
const appDir = process.env.TAKO_TEST_DESKTOP_APP;
const showsComputerUse = process.env.TAKO_TEST_DESKTOP_COMPUTER_USE === "1";
delete process.env.TAKO_TEST_DESKTOP_OWNER_TOKEN;
delete process.env.TAKO_TEST_DESKTOP_APP;
delete process.env.TAKO_TEST_DESKTOP_COMPUTER_USE;

function packagedLinuxAppWithOpenAtLogin(dir) {
  const commands = createDesktopCommands({ isCurrent: () => true });
  const app = { isPackaged: true, getLoginItemSettings: () => ({}), setLoginItemSettings() {} };
  const loginItem = createOpenAtLogin({ app, file: join(dir, "open-at-login.json"), platform: "linux", env: { XDG_CONFIG_HOME: dir }, home: dir, execPath: "/opt/tako/tako" });
  const setOpenAtLogin = installOpenAtLogin({ ipcMain: { handle() {} }, guard: (_channel, handler) => handler, loginItem, changed() {} });
  commands.add("open-at-login", ({ on }) => setOpenAtLogin(on));
  return commands;
}

const OWN_WINDOW_TARGETS = ["w-7", "p-4242"];

function appThatShowsComputerUse(post) {
  const folder = join(process.env.TAKO_DATA_DIR, "stand-in-app");
  const locked = () => existsSync(join(folder, "locked"));
  const keepsBotsOut = () => existsSync(join(folder, "keeps-bots-out"));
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
  commands.add("computer-use/small-picture", ({ picture }) => ({ jpeg: picture }));
  told("begin", ({ chat, targets }) => {
    shown.add(chat);
    if (locked()) return "locked";
    return targets.some((target) => OWN_WINDOW_TARGETS.includes(target)) ? "own-window" : "go";
  });
  told("point", ({ x, y }) => ({ display: "1", x, y }));
  told("end", () => (keepsBotsOut() ? "own-window" : "ended"));
  told("done", ({ chat }) => { shown.delete(chat); });
  const stop = join(folder, "stop");
  watchFile(stop, { interval: 25, persistent: false }, (now) => {
    if (!now.size) return;
    post({ type: COMPUTER_USE_STOPPED, chats: [...shown], why: readFileSync(stop, "utf8") });
    shown.clear();
  });
  return commands;
}

if (token || appDir || showsComputerUse) {
  const listeners = [];
  const server = { postMessage: (message) => queueMicrotask(() => { for (const listener of listeners) listener({ data: message }); }) };
  const app = appDir ? packagedLinuxAppWithOpenAtLogin(appDir) : showsComputerUse ? appThatShowsComputerUse(server.postMessage) : null;
  Object.defineProperty(process, "parentPort", {
    value: {
      on(event, listener) {
        if (event !== "message") return;
        listeners.push(listener);
        if (listeners.length > 1) return;
        const waiting = [
          ...(token ? [{ type: "tako:desktop-mutation-token", token }] : []),
          { type: "tako:saved-secrets-key", unavailable: true },
        ];
        setImmediate(() => { for (const data of waiting) for (const heard of listeners) heard({ data }); });
      },
      postMessage(message) { app?.receive(server, message); },
    },
  });
}
