import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import afterPack from "./after-pack.mjs";
import { checkWindowsServer } from "./windows-package-trim.mjs";

const temporaryDirectories = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

function windowsApp() {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), "tako-after-pack-win-"));
  temporaryDirectories.push(appOutDir);
  const resources = path.join(appOutDir, "resources");
  const files = [
    "native-modules/node_modules/@resvg/resvg-js/package.json",
    "server/index.js",
    "server/drivers/agents-proxy.js",
  ];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(resources, file)), { recursive: true });
    fs.writeFileSync(path.join(resources, file), "fixture");
  }
  return { appOutDir, resources };
}

const tree = (directory) => fs.readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
  .sort();

describe("Windows package trim", () => {
  it("runs as the Windows afterPack step", async () => {
    const { appOutDir, resources } = windowsApp();
    fs.rmSync(path.join(resources, "native-modules"), { recursive: true });
    await afterPack({ electronPlatformName: "win32", arch: 1, appOutDir });
    expect(tree(resources)).toEqual(["server/drivers/agents-proxy.js", "server/index.js"]);
  });

  it("refuses a server that carries tsc output beside its bundles", async () => {
    const { resources } = windowsApp();
    fs.mkdirSync(path.join(resources, "server", "shared"));
    await expect(checkWindowsServer(resources, true)).rejects.toThrow(/tsc output beside its bundles: shared/);
  });
});
