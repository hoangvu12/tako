import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import afterPack from "./after-pack.mjs";
import { trimWindowsPackage } from "./windows-package-trim.mjs";

const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

function windowsApp() {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-after-pack-win-"));
  temporaryDirectories.push(appOutDir);
  const resources = path.join(appOutDir, "resources");
  const files = [
    "cloudflared/cloudflared.exe",
    "duckdb/node_modules/onnxruntime-node/bin/napi-v6/win32/x64/onnxruntime.dll",
    "duckdb/node_modules/onnxruntime-common/package.json",
    "duckdb/node_modules/@duckdb/node-api/package.json",
    "server/index.js",
    "server/drivers/agents-proxy.js",
  ];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(resources, file)), { recursive: true });
    fs.writeFileSync(path.join(resources, file), "fixture");
  }
  fs.writeFileSync(path.join(appOutDir, "LICENSES.chromium.html"), "fixture");
  return { appOutDir, resources };
}

const tree = (directory) => fs.readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
  .sort();

describe("Windows package trim", () => {
  it("leaves out cloudflared and the voice runtime", async () => {
    const { resources } = windowsApp();
    await trimWindowsPackage(resources, true);
    expect(tree(resources)).toEqual([
      "duckdb/node_modules/@duckdb/node-api/package.json",
      "server/drivers/agents-proxy.js",
      "server/index.js",
    ]);
  });

  it("runs as the Windows afterPack step", async () => {
    const { appOutDir, resources } = windowsApp();
    fs.rmSync(path.join(resources, "duckdb"), { recursive: true });
    await afterPack({ electronPlatformName: "win32", arch: 1, appOutDir });
    expect(tree(resources)).toEqual(["server/drivers/agents-proxy.js", "server/index.js"]);
  });

  it("refuses a server that carries tsc output beside its bundles", async () => {
    const { resources } = windowsApp();
    fs.mkdirSync(path.join(resources, "server", "shared"));
    await expect(trimWindowsPackage(resources, true)).rejects.toThrow(/tsc output beside its bundles: shared/);
  });
});
