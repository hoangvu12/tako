import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

import { createLocalOriginAnswer } from "./local-origin-answer.mjs";
import { waitForLocalStartup } from "./local-startup.mjs";

const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
const preload = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8");
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const tick = () => new Promise(resolve => setImmediate(resolve));

test("local IPC waits the same startup and times out without cancelling its server", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const local = deferred();
  const waiting = waitForLocalStartup(local.promise, 100);
  const timedOut = assert.rejects(waiting, /still starting/);
  t.mock.timers.tick(100);
  await timedOut;
  const retry = waitForLocalStartup(local.promise, 100);
  local.resolve(true);
  await retry;
});

test("the actual local IPC bridge shares pending boot and gives a clear failure after unsuccessful boot", async () => {
  const from = main.indexOf("const localServerRequest = async");
  // the function ends at its own closing brace, whatever main.mjs declares after it
  const to = main.indexOf("\n};", from) + 3;
  const source = main.slice(from, to);
  assert.ok(from > 0 && to > from);
  const startup = deferred(), fetched = [];
  const context = { localRuntimeStarting: startup.promise, serverReady: false, serverProc: null,
    app: { isPackaged: true }, waitForLocalStartup, SERVER_PORT: 29001, desktopMutationToken: "fixture-only-token",
    DESKTOP_MUTATION_HEADER: "x-fixture-owner", fetch: async (url, init) => { fetched.push({ url, init }); return Response.json({ ok: true }); } };
  runInNewContext(`${source}\nglobalThis.requestLocal = localServerRequest;`, context);
  const requested = context.requestLocal("/api/workspace-backup/status");
  await tick();
  assert.deepEqual(fetched, []);
  context.serverReady = true; context.serverProc = {};
  startup.resolve(true);
  assert.equal((await requested).ok, true);
  assert.equal(fetched[0].url, "http://127.0.0.1:29001/api/workspace-backup/status");
  assert.equal(fetched[0].init.headers["x-fixture-owner"], "fixture-only-token");
  context.serverReady = false; context.serverProc = null; context.localRuntimeStarting = Promise.resolve(false);
  await assert.rejects(context.requestLocal("/api/workspace-backup/status"), /background server is unavailable/);
  context.localRuntimeStarting = Promise.reject(new Error("fixture startup failure"));
  await assert.rejects(context.requestLocal("/api/workspace-backup/status"), /background server is unavailable/);
});

test("an early window trusts only the confirmed local port on each new navigation", () => {
  const oldOrigin = "http://127.0.0.1:8799", actualOrigin = "http://127.0.0.1:18799";
  const from = main.indexOf("function rendererOrigin() {");
  const to = main.indexOf("\nfunction respondToDisplayMediaRequest", from);
  const context = { app: { isPackaged: true }, serverReady: false, SERVER_PORT: 8799,
    desktopRemoteAccess: null, DEV_URL: "http://localhost:5173", URL, createLocalOriginAnswer, held: [], setLocalOrigin: () => {},
    ipcMain: { on: (_channel, handler) => { context.originHandler = handler; } } };
  runInNewContext(main.slice(from, to), context);
  function bridge(origin, unavailable = false) {
    let result;
    runInNewContext(preload, { process: { platform: "fixture", argv: [
      `--dusk-local-origin=${oldOrigin}`, "--dusk-current-local-origin=1", "--dusk-company-desktop=1",
    ] }, location: { origin }, navigator: {}, TextEncoder,
    require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_key, value) => { result = value; } },
      ipcRenderer: { on() {}, removeListener() {}, invoke: async () => {}, sendSync: channel => {
        if (channel !== "desktop:local-origin") return false;
        if (unavailable) throw new Error("fixture unavailable");
        const event = { senderFrame: { url: `${origin}/` } }; context.originHandler(event);
        if (!("returnValue" in event)) context.held.push(event);
        return event.returnValue;
      } } }) });
    return result;
  }
  assert.equal(bridge(oldOrigin).app.ownPage, false, "an occupied guessed port is untrusted before child identity is verified");
  assert.equal(bridge(oldOrigin).cloudAccount, undefined);
  context.SERVER_PORT = 18799; context.serverReady = true;
  context.ownOriginSettled();
  assert.deepEqual(context.held.map(event => event.returnValue), [actualOrigin, actualOrigin], "a page held at the guessed port learns the confirmed origin, which it is not");
  assert.equal(bridge(actualOrigin).app.ownPage, true);
  assert.ok(bridge(actualOrigin).cloudAccount);
  assert.equal(bridge(oldOrigin).app.ownPage, false);
  assert.equal(bridge(actualOrigin, true).app.ownPage, false, "origin IPC failure must not use the stale argument");
  context.app.isPackaged = false; context.serverReady = false;
  assert.equal(bridge(context.DEV_URL).app.ownPage, true, "the separate dev renderer retains its origin");
  context.app.isPackaged = true; context.SERVER_PORT = 28799;
  assert.equal(bridge("http://127.0.0.1:28799").app.ownPage, false, "before ready the page is held (a sync IPC waits in Electron)");
  const page = context.held.at(-1);
  assert.equal(page.senderFrame.url, "http://127.0.0.1:28799/");
  context.serverReady = true; context.ownOriginSettled();
  assert.equal(page.returnValue, "http://127.0.0.1:28799", "the held page at the picked port is answered once the server is ready");
});
