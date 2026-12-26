import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

import { createUpdateRoutes } from "../server/routes/updates.ts";
import { quietNow } from "./app-update.mjs";
import { quietSignals } from "./update-when-quiet-main.mjs";

async function appBesideItsServer(t, busy) {
  const route = createUpdateRoutes(() => null, () => busy);
  const server = createServer((req, res) => route({
    req, res, path: req.url, method: req.method, auth: { kind: "loopback", trust: "owner" },
    json: (to, status, body) => { to.statusCode = status; to.end(JSON.stringify(body)); },
  }));
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  t.after(() => server.close());
  return quietSignals({
    powerMonitor: { getSystemIdleTime: () => 11 * 60, getSystemIdleState: () => "idle", on() {} },
    window: () => null, lastInput: () => 0, focused: () => false, busy: () => null,
    local: (path, init) => fetch(`http://127.0.0.1:${server.address().port}${path}`, init),
  });
}

test("a computer nobody touched and whose server does nothing is quiet enough to update", async (t) => {
  assert.equal(await quietNow(await appBesideItsServer(t, [])), true);
});

test("whatever the server is still doing holds the update", async (t) => {
  for (const doing of ["turn", "run", "live-call", "computer", "maintenance"]) {
    assert.equal(await quietNow(await appBesideItsServer(t, [doing])), false, doing);
  }
});
