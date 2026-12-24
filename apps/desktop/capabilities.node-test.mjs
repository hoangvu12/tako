import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { desktopCapabilities } = require("./capabilities.cjs");

test("a remote server's page is told this computer offers no voice, and one of an older release finds no screen or local control", () => {
  const local = desktopCapabilities({ platform: "darwin", env: {}, packaged: true });
  const remote = desktopCapabilities({ platform: "darwin", env: {}, packaged: true, remote: true });
  assert.equal(local.remote, false);
  assert.equal(remote.remote, true);
  assert.equal(remote.dictation.available, false);
  assert.equal(remote.dictation.reasonCode, "remote-server");
  assert.deepEqual(remote.screenPreview, { available: false, interaction: "none", reasonCode: "remote-server" });
  assert.equal(remote.localComputer.available, false);
  assert.equal(remote.localComputer.enabled, false);
  assert.equal(remote.localComputer.reasonCode, "remote-server");
  assert.equal(remote.host.platform, "darwin");
  assert.equal(remote.host.homeDir, "");
  assert.notEqual(local.host.homeDir, "");
});

test("a place the person chose listens through this computer's own recognizer, nothing else", () => {
  for (const platform of ["darwin", "win32"]) {
    const place = desktopCapabilities({ platform, env: {}, packaged: true, remote: true, placeSpeech: true });
    assert.equal(place.dictation.available, true, platform);
    assert.equal(place.dictation.onDevice, true, platform);
    assert.equal(place.localComputer.available, false);
    assert.equal(place.host.homeDir, "");
  }
  const linux = desktopCapabilities({ platform: "linux", env: { DISPLAY: ":0" }, remote: true, placeSpeech: true });
  assert.deepEqual(linux.dictation, { available: false, engine: "none", onDevice: false, reasonCode: "remote-server" });
  const unknown = desktopCapabilities({ platform: "darwin", env: {}, remote: true });
  assert.equal(unknown.dictation.reasonCode, "remote-server");
});
