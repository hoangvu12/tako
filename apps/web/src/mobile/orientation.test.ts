import { readFileSync } from "node:fs";
import { expect, it } from "vite-plus/test";

it("keeps the phone app portrait only", () => {
  const manifest = readFileSync(new URL("../../../mobile/android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  expect(manifest).toContain('android:screenOrientation="portrait"');
});
