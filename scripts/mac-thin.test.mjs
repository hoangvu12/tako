import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { isMachO } from "./mac-thin.mjs";

// Real Mach-O fixtures: /usr/bin binaries are arm64e, not arm64, so compile.
const canBuildMachO = process.platform === "darwin" && fs.existsSync("/usr/bin/lipo") &&
  spawnSync("cc", ["--version"]).status === 0;

describe.skipIf(!canBuildMachO)("Mach-O files", () => {
  let directory;
  const file = (name) => path.join(directory, name);

  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "tako-mac-thin-"));
    fs.writeFileSync(file("main.c"), "int main(void) { return 0; }\n");
    for (const arch of ["arm64", "x86_64"]) execFileSync("cc", ["-arch", arch, "-o", file(arch), file("main.c")]);
    execFileSync("/usr/bin/lipo", ["-create", file("arm64"), file("x86_64"), "-output", file("fat")]);
  });
  afterAll(() => fs.rmSync(directory, { recursive: true, force: true }));

  it("are recognized by their header", async () => {
    expect(await isMachO(file("fat"))).toBe(true);
    expect(await isMachO(file("arm64"))).toBe(true);
    expect(await isMachO(file("main.c"))).toBe(false);
  });
});
