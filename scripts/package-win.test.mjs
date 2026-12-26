import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vite-plus/test";

const builder = createRequire(createRequire(import.meta.url).resolve("electron-builder/package.json"));
builder("app-builder-lib");
const { WinPackager } = builder("app-builder-lib/out/winPackager");
const config = builder("js-yaml").load(readFileSync(new URL("../build/electron-builder.yml", import.meta.url), "utf8"));
const signs = (file) => WinPackager.prototype.shouldSignFile.call({ platformSpecificBuildOptions: config.win }, file, true);

describe("windows signing", () => {
  it("signs the app, installer and uninstaller", () => {
    for (const file of ["Tako.exe", "Tako-0.2.25-setup.exe", "__uninstaller-nsis-tako.exe", "elevate.exe"]) {
      expect(signs(file), file).toBe(true);
    }
  });
});
