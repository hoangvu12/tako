import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vite-plus/test";
import afterPack from "./after-pack.mjs";

const temporaryDirectories = [];
const LEFT_OUT_ON_LINUX = ["chrome_crashpad_handler", "libvk_swiftshader.so", "vk_swiftshader_icd.json", "libvulkan.so.1"];

function fixture() {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-after-pack-"));
  temporaryDirectories.push(appOutDir);
  const resources = path.join(appOutDir, "resources");
  fs.mkdirSync(resources, { mode: 0o775 });
  fs.writeFileSync(path.join(appOutDir, "LICENSES.chromium.html"), "Chromium's notices");
  for (const file of LEFT_OUT_ON_LINUX) fs.writeFileSync(path.join(appOutDir, file), "fixture");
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

describe("Linux runtime files the app never uses", () => {
  it("leaves out software 3D, the Vulkan loader and the crash handler, and keeps the rest", async () => {
    const { appOutDir } = fixture();
    const shipped = ["chrome-sandbox", "libEGL.so", "libGLESv2.so", "tako"];
    for (const file of shipped) fs.writeFileSync(path.join(appOutDir, file), "fixture");
    await afterPack({ electronPlatformName: "linux", appOutDir });
    expect(fs.readdirSync(appOutDir).sort()).toEqual(["LICENSES.chromium.html.gz", "chrome-sandbox", "libEGL.so", "libGLESv2.so", "resources", "tako"]);
  });

  it.each(LEFT_OUT_ON_LINUX)("stops the build when Electron no longer ships %s under that name", async (file) => {
    const { appOutDir } = fixture();
    fs.rmSync(path.join(appOutDir, file));
    await expect(afterPack({ electronPlatformName: "linux", appOutDir })).rejects.toThrow(file);
  });
});

describe("Chromium's licence page", () => {
  it.each(["linux", "win32"])("travels compressed on %s", async (electronPlatformName) => {
    const { appOutDir } = fixture();
    await afterPack({ electronPlatformName, appOutDir });
    expect(fs.existsSync(path.join(appOutDir, "LICENSES.chromium.html"))).toBe(false);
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
