import { execFile } from "node:child_process";
import { chmod, lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parsePartsManifest } from "../apps/server/app-parts.ts";
import { pinnedDuckdbVersion, pinnedOnePasswordVersion, pinnedResvgVersion, verifyDuckdbTree } from "./prepare-duckdb.mjs";
import { trimWindowsPackage } from "./windows-package-trim.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

async function requireRealDirectory(directory, mode = 0o755) {
  const details = await lstat(directory);
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error(`Package resource must be a real directory: ${directory}`);
  }
  if (mode !== undefined) await chmod(directory, mode);
}

export async function validateBrowserPart(resources, target, required) {
  const text = await readFile(path.join(resources, "parts.json"), "utf8").catch((error) => {
    if (error?.code === "ENOENT" && !required) return null;
    throw new Error(`The Mac app ships no parts.json: ${error?.message ?? error}`);
  });
  if (text === null) return;
  const browser = parsePartsManifest(JSON.parse(text)).parts.find((part) => part.name === "browser");
  if (!browser || browser.target !== target) throw new Error(`parts.json pins no browser for ${target}`);
}

// The DuckDB binding the server requires at runtime (apps/server/data/engine.ts):
// the pinned packages, the native binding beside its library, and on macOS
// only this app's slice, so an Intel Mac never gets an arm64-only dylib.
async function validateDuckdb(resources, platform, arch, required) {
  const duckdb = path.join(resources, "duckdb");
  const present = await lstat(duckdb).then(() => true, (error) => {
    if (error?.code === "ENOENT") return false;
    throw error;
  });
  // Unit fixtures carry only the resources they test; a real build fails
  // closed because electron-builder only warns about a missing `from`.
  if (!present && !required) return;
  if (!arch) throw new Error(`Unsupported DuckDB package architecture: ${arch}`);
  await requireRealDirectory(duckdb, platform === "win32" ? undefined : 0o755);
  await verifyDuckdbTree(duckdb, platform, arch, pinnedDuckdbVersion(root), pinnedResvgVersion(root), pinnedOnePasswordVersion(root));
}

async function stripLinuxAddons(resources) {
  const modules = path.join(resources, "duckdb", "node_modules");
  await promisify(execFile)("strip", [
    "--strip-unneeded",
    path.join(modules, "@node-datachannel", "linux-x64-gnu", "node_datachannel.node"),
    path.join(modules, "onnxruntime-node", "bin", "napi-v6", "linux", "x64", "onnxruntime_binding.node"),
  ]);
}

// electron-builder normalizes copied resource directories to 0775. That is
// unsafe for a root-owned executable path after DEB/AppImage installation, so
// repair and revalidate the exact tree after resources are copied and before
// either artifact target is assembled.
export default async function afterPack(context) {
  const resources = context.packager?.getResourcesDir?.(context.appOutDir) ?? (
    context.electronPlatformName === "darwin"
      ? path.join(context.appOutDir, "Tako.app", "Contents", "Resources")
      : path.join(context.appOutDir, "resources")
  );
  if (context.electronPlatformName === "win32") await trimWindowsPackage(resources, Boolean(context.packager));
  const arch = { 1: "x64", 3: "arm64" }[context.arch];
  // electron-builder only warns about a missing extraResources file.
  if (context.electronPlatformName === "darwin") await validateBrowserPart(resources, `darwin-${arch}`, Boolean(context.packager));
  if (context.packager && context.electronPlatformName === "linux") await stripLinuxAddons(resources);
  await validateDuckdb(resources, context.electronPlatformName, arch, Boolean(context.packager));

  if (context.electronPlatformName !== "linux") return;

  for (const directory of [context.appOutDir, resources]) await requireRealDirectory(directory);
}
