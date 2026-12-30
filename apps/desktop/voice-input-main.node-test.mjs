import test from "node:test";
import assert from "node:assert/strict";
import { installVoiceInput } from "./voice-input-main.mjs";

function harness({ placePage = () => false, prefsFile } = {}) {
  const h = { handlers: new Map(), guards: [], log: [] };
  installVoiceInput({
    ipcMain: { handle: (channel, handler) => h.handlers.set(channel, handler) },
    localOnly: (channel, handler) => {
      h.guards.push(channel);
      return (...args) => handler(...args);
    },
    placePage, prefsFile,
    log: line => h.log.push(line),
  });
  h.invoke = (channel, ...args) => h.handlers.get(channel)({}, ...args);
  return h;
}

test("Settings > Voice's choices are one record for this computer, whichever page asks: kept, read back, junk refused", async () => {
  let kept = null;
  const prefsFile = {
    read: () => { if (kept === null) throw Object.assign(new Error("missing"), { code: "ENOENT" }); return structuredClone(kept); },
    write: value => { kept = structuredClone(value); },
  };
  // the person picks OpenAI on this computer's own page (port 8799)...
  const local = harness({ prefsFile });
  assert.equal(await local.invoke("voice-input:prefs:read"), null);
  assert.deepEqual(local.log, []);
  await local.invoke("voice-input:prefs:write", JSON.stringify({ engine: "openai", language: "en-US" }));
  assert.deepEqual(local.guards, ["voice-input:prefs:read", "voice-input:prefs:write"]);
  // ...and the same choice is there when the window shows their Cloud, or the page comes up on another port
  const place = harness({ prefsFile, placePage: () => true });
  assert.deepEqual(JSON.parse(await place.invoke("voice-input:prefs:read")), { engine: "openai", language: "en-US" });
  assert.deepEqual(place.guards, []);

  for (const bad of ["[]", "null", "\"openai\"", "{", "x".repeat(20_000), 42]) {
    await assert.rejects(Promise.resolve().then(() => local.invoke("voice-input:prefs:write", bad)));
  }
  assert.deepEqual(kept, { engine: "openai", language: "en-US" });

  const without = harness();
  assert.equal(await without.invoke("voice-input:prefs:read"), null);
  await assert.rejects(Promise.resolve().then(() => without.invoke("voice-input:prefs:write", "{}")));
});
