import { execFile } from "node:child_process";
import { chmod, lstat, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { verifyBrowserBundle } from "./prepare-browser.mjs";
import { parsePartsManifest } from "../apps/server/app-parts.ts";
import { pinnedDuckdbVersion, pinnedOnePasswordVersion, pinnedResvgVersion, verifyDuckdbTree } from "./prepare-duckdb.mjs";
import { trimWindowsPackage } from "./windows-package-trim.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export const LINUX_LEFT_OUT = ["chrome_crashpad_handler", "libvk_swiftshader.so", "vk_swiftshader_icd.json", "libvulkan.so.1"];

async function requireRealDirectory(directory, mode = 0o755) {
  const details = await lstat(directory);
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error(`Package resource must be a real directory: ${directory}`);
  }
  if (mode !== undefined) await chmod(directory, mode);
}

/** A Mac app without the browser must pin the downloadable one for its own architecture. */
export async function validateBrowserPart(resources, target, required) {
  const text = await readFile(path.join(resources, "parts.json"), "utf8").catch((error) => {
    if (error?.code === "ENOENT" && !required) return null;
    throw new Error(`The Mac app ships neither the browser nor parts.json: ${error?.message ?? error}`);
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

async function compressChromiumLicenses(appOutDir) {
  const licenses = path.join(appOutDir, "LICENSES.chromium.html");
  await writeFile(`${licenses}.gz`, gzipSync(await readFile(licenses), { level: 9 }));
  await rm(licenses);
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
  // electron-builder itself deletes the page from a Mac app (app-builder-lib electronMac.js)
  if (context.electronPlatformName !== "darwin") await compressChromiumLicenses(context.appOutDir);
  const browserRoot = path.join(resources, "browser-engine");
  const hasBrowser = await lstat(browserRoot).then(() => true, (error) => {
    if (error?.code === "ENOENT") return false;
    throw error;
  });
  const arch = { 1: "x64", 3: "arm64" }[context.arch];
  // electron-builder warns and skips missing extraResources. A real package
  // must fail here, before signing, rather than silently ship without Chrome.
  if (!hasBrowser && context.electronPlatformName === "darwin") {
    await validateBrowserPart(resources, `darwin-${arch}`, Boolean(context.packager));
  } else if (hasBrowser || (context.packager && context.electronPlatformName !== "win32")) {
    if (!arch) throw new Error(`Unsupported desktop browser package architecture: ${context.arch}`);
    await verifyBrowserBundle(browserRoot, `${context.electronPlatformName}-${arch}`);
  }
  if (context.packager && context.electronPlatformName === "linux") await stripLinuxAddons(resources);
  await validateDuckdb(resources, context.electronPlatformName, arch, Boolean(context.packager));

  if (context.electronPlatformName !== "linux") return;

  for (const file of LINUX_LEFT_OUT) await rm(path.join(context.appOutDir, file));
  for (const directory of [context.appOutDir, resources]) await requireRealDirectory(directory);
}
