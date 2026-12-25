// node --test apps/mobile/ios/swift.node-test.mjs (a Mac with Xcode's swiftc)
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const here = fileURLToPath(new URL(".", import.meta.url));
const swiftc = (() => { try { execFileSync("xcrun", ["--find", "swiftc"], { stdio: "ignore" }); return true; } catch { return false; } })();

for (const [title, sources] of [
  ["a send in another chat starts its flight on that chat's colours", ["App/App/FlightLook.swift", "App/Tests/FlightLook/main.swift"]],
  ["a stopped keyboard drops the status bar band and the frozen safe area once the page is back down, even with the keyboard still on screen", ["App/App/KeyboardLanding.swift", "App/Tests/KeyboardLanding/main.swift"]],
  ["willPresent shows the system banner except for the conversation on screen, and a sealed preview opens", ["App/App/NotificationPresentation.swift", "App/Shared/TurnLineKey.swift", "App/Tests/NotificationPresentation/main.swift"]],
]) test(title, { skip: process.platform !== "darwin" || !swiftc }, () => {
  const dir = mkdtempSync(join(tmpdir(), "tako-swift-"));
  try {
    const binary = join(dir, "check");
    execFileSync("xcrun", ["swiftc", ...sources.map((file) => join(here, file)), "-o", binary], { stdio: "pipe" });
    assert.equal(execFileSync(binary, { encoding: "utf8" }).trim(), "ok");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
