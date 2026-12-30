import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import localOrigin from "./local-origin.cjs";

test("browser grant bridge is local-only and keeps the exact device and boolean", async () => {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  const start = source.indexOf('ipcMain.handle("companion:browser-control"');
  const end = source.indexOf('ipcMain.handle("companion:revoke"', start);
  assert.ok(start >= 0 && end > start);
  let handle;
  const calls = [];
  localOrigin.setLocalOrigin("http://127.0.0.1:49210");
  vm.runInNewContext(source.slice(start, end), {
    ipcMain: { handle: (_channel, handler) => { handle = handler; } },
    localOnly: localOrigin.localOnly,
    companionBrowserControlAccess: (...args) => { calls.push(args); return Promise.resolve(); },
    desktopCompanionState: () => ({ enabled: true }),
  });
  const local = { senderFrame: { url: "http://127.0.0.1:49210/" } };
  assert.deepEqual(await handle(local, "phone-1", true), { enabled: true });
  await handle(local, "phone-1", false);
  assert.deepEqual(calls, [["phone-1", true], ["phone-1", false]]);
  assert.throws(() => handle({ senderFrame: { url: "https://remote.invalid/" } }, "phone-1", true), /only available/);
  assert.equal(calls.length, 2);
});

for (const [name, path] of [["companionBrowserControlAccess", "browser-control"], ["companionCloudDesktopAccess", "cloud-desktop"]]) {
  test(`${path} access reaches only the fixed sidecar path, refuses bad ids, and reports save failure`, async () => {
    const source = readFileSync(new URL("./companion.mjs", import.meta.url), "utf8");
    const start = source.indexOf(`export async function ${name}`);
    assert.ok(start >= 0);
    const calls = [];
    let fail = false;
    const context = vm.createContext({
      proc: {},
      companionState: () => ({ enabled: true }),
      control: async (...args) => { if (fail) throw new Error("save failed"); calls.push(args); },
    });
    vm.runInContext(source.slice(start, source.indexOf("\n}\n", start) + 3).replace("export ", ""), context);
    const change = context[name];
    await change("phone-1", true);
    await change("phone-1", false);
    for (const id of ["../other", "phone?all=1", "a".repeat(65), "", undefined]) await change(id, true);
    assert.deepEqual(calls, [["POST", `/devices/phone-1/${path}`], ["DELETE", `/devices/phone-1/${path}`]]);
    fail = true;
    await assert.rejects(change("phone-1", true), /save failed/);
  });
}

test("removing a phone reports a removal the sidecar could not save", async () => {
  const source = readFileSync(new URL("./companion.mjs", import.meta.url), "utf8");
  const start = source.indexOf("export async function companionRevoke");
  const end = source.indexOf("export async function", start + 1);
  assert.ok(start >= 0 && end > start);
  const context = vm.createContext({
    proc: {},
    companionState: () => ({ enabled: true }),
    control: async () => { throw new Error("could not save the device removal"); },
  });
  vm.runInContext(source.slice(start, end).replace("export ", ""), context);
  await assert.rejects(context.companionRevoke("phone-1"), /could not save the device removal/);
});
