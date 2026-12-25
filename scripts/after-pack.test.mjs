import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vite-plus/test";
import afterPack from "./after-pack.mjs";

const temporaryDirectories = [];

function fixture() {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-after-pack-"));
  temporaryDirectories.push(appOutDir);
  const resources = path.join(appOutDir, "resources");
  fs.mkdirSync(resources, { mode: 0o775 });
  fs.writeFileSync(path.join(appOutDir, "LICENSES.chromium.html"), "Chromium's notices");
  for (const directory of [appOutDir, resources]) fs.chmodSync(directory, 0o775);
  return { appOutDir, resources };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe.skipIf(process.platform === "win32")("Linux afterPack permissions", () => {
  it("repairs the app's own folders", async () => {
    const { appOutDir, resources } = fixture();

    await afterPack({ electronPlatformName: "linux", appOutDir });

    for (const directory of [appOutDir, resources]) expect(fs.lstatSync(directory).mode & 0o777).toBe(0o755);
  });

  it("fails closed when the resources are replaced by a symlink", async () => {
    const { appOutDir, resources } = fixture();
    const replacement = path.join(appOutDir, "replacement");
    fs.mkdirSync(replacement);
    fs.rmSync(resources, { recursive: true });
    fs.symlinkSync(replacement, resources, "dir");
    await expect(afterPack({ electronPlatformName: "linux", appOutDir })).rejects.toThrow(
      "must be a real directory",
    );
  });

  it("leaves non-Linux package modes unchanged", async () => {
    const { appOutDir, resources } = fixture();
    await afterPack({ electronPlatformName: "darwin", appOutDir });
    expect(fs.lstatSync(resources).mode & 0o777).toBe(0o775);
  });
});

describe("Chromium's licence page", () => {
  it.each(["linux", "win32"])("travels compressed on %s", async (electronPlatformName) => {
    const { appOutDir } = fixture();
    await afterPack({ electronPlatformName, appOutDir });
    expect(fs.readdirSync(appOutDir).sort()).toEqual(["LICENSES.chromium.html.gz", "resources"]);
    expect(gunzipSync(fs.readFileSync(path.join(appOutDir, "LICENSES.chromium.html.gz"))).toString()).toBe("Chromium's notices");
  });
});

describe("desktop browser package gate", () => {
  it("rejects a missing browser manifest instead of accepting partial resources", async () => {
    const { appOutDir, resources } = fixture();
    fs.mkdirSync(path.join(resources, "browser-engine"));
    await expect(afterPack({ electronPlatformName: "win32", arch: 1, appOutDir }))
      .rejects.toThrow(/manifest\.json/);
  });

  it("rejects an unsupported package architecture before accepting the browser", async () => {
    const { appOutDir, resources } = fixture();
    fs.mkdirSync(path.join(resources, "browser-engine"));
    await expect(afterPack({ electronPlatformName: "win32", arch: 0, appOutDir }))
      .rejects.toThrow(/Unsupported desktop browser package architecture/);
  });
});
