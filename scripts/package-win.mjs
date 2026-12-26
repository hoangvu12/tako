// runs electron-builder for windows. electron-builder signs with WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD (a .pfx) when they
// are set; without them the build is unsigned.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const cli = join(dirname(createRequire(import.meta.url).resolve("electron-builder/package.json")), "cli.js");
const build = (target, env = {}) => {
  const args = [cli, "--config", "build/electron-builder.yml", "--win", ...target, "--publish", "never", ...process.argv.slice(2)];
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });
  if (status !== 0) process.exit(status ?? 1);
};
// BCJ: the filter the installer's unpacker is known to read (https://github.com/electron-userland/electron-builder/issues/9983)
const smallestSetup = { ELECTRON_BUILDER_COMPRESSION_LEVEL: "9", ELECTRON_BUILDER_7Z_FILTER: "BCJ" };
build(["zip"]);
build(["nsis", "--prepackaged", "release/win-unpacked"], smallestSetup);
