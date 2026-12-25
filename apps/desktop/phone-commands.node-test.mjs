import assert from "node:assert/strict";
import test from "node:test";

import { createDesktopCommands, DESKTOP_COMMAND } from "./desktop-commands.mjs";
import { addPhoneCommands } from "./phone-commands.mjs";

const CODE = "tako_pair_secret";

function appWithOnePhone() {
  const phone = { id: "p1", name: "Pocket", cloudDesktopAccess: false, browserControlAccess: false };
  const state = { enabled: true, keepAwake: false, devices: [phone], connectedDeviceIds: ["p1"], pairing: { token: CODE } };
  const commands = createDesktopCommands({ isCurrent: () => true });
  addPhoneCommands(commands, {
    state: async () => state, start: async () => state, stop: async () => ({ ...state, enabled: false, devices: [] }), setKeepAwake: async on => ({ ...state, keepAwake: on }),
    revoke: async () => state, allowComputer: async (_id, allowed) => { phone.cloudDesktopAccess = allowed; }, allowBrowser: async () => {},
  });
  return (command, input = {}) => new Promise(resolve => commands.receive({ postMessage: resolve }, { type: DESKTOP_COMMAND, requestId: "r", command, input }));
}

test("a bot sees the paired phones and never the pairing code", async () => {
  const ask = appWithOnePhone();
  for (const command of ["phone-access/state", "phone-access/on", "phone-access/off"]) assert.ok(!JSON.stringify(await ask(command)).includes(CODE), command);
  assert.deepEqual((await ask("phone-access/state")).state.phones, [{ id: "p1", name: "Pocket", connected: true, seesComputer: false, controlsBrowser: false }]);
});

test("a phone's right is done only once the app has changed it", async () => {
  const ask = appWithOnePhone();
  assert.equal((await ask("phone-access/phone-may", { phoneId: "p1", phoneName: "Pocket", seeComputer: true })).state.seesComputer, true);
  assert.equal((await ask("phone-access/phone-may", { phoneId: "p1", phoneName: "Pocket", controlBrowser: true })).ok, false);
  assert.equal((await ask("phone-access/phone-may", { phoneId: "p1", phoneName: "Tablet", seeComputer: true })).error, "No paired phone has this id and name.");
  assert.equal((await ask("phone-access/remove-phone", { phoneId: "p1", phoneName: "Pocket" })).ok, false);
});
