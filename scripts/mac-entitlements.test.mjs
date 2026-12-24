import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

const plist = readFileSync(new URL("../build/entitlements.mac.plist", import.meta.url), "utf8");
const granted = (key) => new RegExp(`<key>${key.replaceAll(".", "\\.")}</key>\\s*<true/>`).test(plist);

describe("macOS entitlements", () => {
  it("keep the JIT and the grants the app already relies on", () => {
    for (const key of ["com.apple.security.cs.allow-jit", "com.apple.security.cs.disable-library-validation", "com.apple.security.device.audio-input"]) {
      expect(granted(key), key).toBe(true);
    }
  });
});
