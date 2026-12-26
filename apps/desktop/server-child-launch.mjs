import path from "node:path";

/** Node keys compile-cache entries by full path, and an AppImage or a translocated macOS app runs from a new path each launch: no cache there. */
export function serverChildLaunch({ resourcesPath, userData, env = process.env }) {
  const pathChangesEachLaunch = Boolean(env.APPIMAGE) || resourcesPath.includes("/AppTranslocation/");
  return {
    entry: path.join(resourcesPath, "server", "desktop-entry.mjs"),
    compileCacheDir: pathChangesEachLaunch ? null : path.join(userData, "server-compile-cache"),
  };
}
