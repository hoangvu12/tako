import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_PORT_TAKEN_EXIT, companionStartError } from "./companion-exit.mjs";

test("a taken port is told to the person with the port", () => {
  assert.match(companionStartError({ code: COMPANION_PORT_TAKEN_EXIT, port: 8810 }), /port 8810/);
});

test("any other exit, or a stop main asked for, points at the log", () => {
  for (const options of [{ code: 1 }, { code: 0 }, { code: COMPANION_PORT_TAKEN_EXIT, expected: true, port: 8810 }]) {
    assert.equal(companionStartError(options), "The companion could not start: check the log");
  }
});
