import { mkdir, rename } from "node:fs/promises";
import path from "node:path";

// app-builder-lib 26 deletes both files from a Mac app once this hook has run (electronMac.js createMacApp)
export default async function keepMacLicenses({ electronPlatformName, appOutDir }) {
  if (electronPlatformName !== "darwin") return;
  const licenses = path.join(appOutDir, "Electron.app", "Contents", "Resources", "licenses");
  await mkdir(licenses);
  await rename(path.join(appOutDir, "LICENSE"), path.join(licenses, "electron-LICENSE.txt"));
  await rename(path.join(appOutDir, "LICENSES.chromium.html"), path.join(licenses, "LICENSES.chromium.html"));
}
