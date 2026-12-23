// stages the windows x64 natives on a mac or linux host, for `pnpm package:win:cross` (no windows machine needed).
// package:prepare stages this host's own natives; this adds win32-x64's beside them.
// electron-builder then needs wine on PATH for the nsis uninstaller (a portable wow64 build such as Kron4ek/Wine-Builds works
// without root); the exe and zip need nothing more. the result is unsigned, so SmartScreen warns.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareCloudflared } from "./prepare-cloudflared.mjs";
import { stageDuckdb } from "./prepare-duckdb.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await prepareCloudflared({ root, platform: "win32", arch: "x64" });
await stageDuckdb({ root, targets: [{ platform: "win32", arch: "x64" }], sign: false });
