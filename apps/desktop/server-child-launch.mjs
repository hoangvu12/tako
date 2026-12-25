import fs from "node:fs";
import path from "node:path";

/** Node keys compile-cache entries by full path, and an AppImage or a translocated macOS app runs from a new path each launch: no cache there. */
/** Where Ubuntu restricts user namespaces, a Chrome the person's own account downloaded runs its sandbox through the root-owned
 * setuid helper this names. An AppImage's copy cannot be one: it is mounted nosuid. */
export function sandboxHelperEnv({ resourcesPath, env = process.env, stat = fs.statSync }) {
  if (env.APPIMAGE) return {};
  const helper = path.join(resourcesPath, "..", "chrome-sandbox");
  try {
    const { uid, mode } = stat(helper);
    return uid === 0 && mode & 0o4000 ? { CHROME_DEVEL_SANDBOX: helper } : {};
  } catch {
    return {};
  }
}

export function serverChildLaunch({ resourcesPath, userData, env = process.env, exists = fs.existsSync }) {
  const serverDir = path.join(resourcesPath, "server");
  const bootstrap = path.join(serverDir, "desktop-entry.mjs");
  if (!exists(bootstrap)) return { entry: path.join(serverDir, "index.js"), compileCacheDir: null };
  const pathChangesEachLaunch = Boolean(env.APPIMAGE) || resourcesPath.includes("/AppTranslocation/");
  return {
    entry: bootstrap,
    compileCacheDir: pathChangesEachLaunch ? null : path.join(userData, "server-compile-cache"),
  };
}
