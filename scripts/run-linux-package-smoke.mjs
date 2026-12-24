import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function cleanupRuntime(directory) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      rmSync(directory, { recursive: true, force: true });
      return;
    } catch {
      // dbus-run-session can exit just before a portal-owned runtime socket
      // disappears. Give that bounded teardown a moment before treating a
      // persistent runtime as a lifecycle failure.
      await delay(100);
    }
  }
  throw new Error(`[run-linux-package-smoke] could not clean released runtime ${directory}`);
}
const appImages = readdirSync(path.join(root, "release")).filter((name) => name.endsWith(".AppImage"));
if (appImages.length !== 1) {
  throw new Error(`[run-linux-package-smoke] expected exactly one AppImage, found ${appImages.length}`);
}
const unpacked = path.join(root, "release", "linux-unpacked", "duskbot");
const appImage = path.join(root, "release", appImages[0]);
const installedDeb = process.env.DUSK_SMOKE_INSTALLED_DEB === "1" ? ["/opt/dusk-bot/duskbot"] : [];

const lanes = [
  ...[unpacked, appImage, ...installedDeb].map((executable) => ({ name: path.basename(executable), executable, env: {} })),
  // a desktop watchdog or package manager sends SIGTERM to Electron itself, not a window close
  { name: "SIGTERM", executable: appImage, env: { DUSK_SMOKE_SIGNAL_SHUTDOWN: "1" } },
  // SIGKILL bypasses Electron's quit hooks: a stale data-directory lease must not strand the next launch
  { name: "hard-death", executable: unpacked, env: { DUSK_SMOKE_HARD_DEATH: "1" } },
  { name: "wayland", executable: unpacked, env: { DUSK_SMOKE_WAYLAND: "1" } },
];

for (const lane of lanes) {
  const runtimeDirectory = mkdtempSync(path.join(tmpdir(), "dusk-linux-smoke-runtime-"));
  chmodSync(runtimeDirectory, 0o700);
  const result = spawnSync(
    "dbus-run-session",
    ["--", "xvfb-run", "-a", process.execPath, path.join(root, "scripts", "smoke-linux-package.mjs")],
    {
      cwd: root,
      env: { ...process.env, ...lane.env, XDG_RUNTIME_DIR: runtimeDirectory, DUSK_SMOKE_EXECUTABLE: lane.executable },
      stdio: "inherit",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`[run-linux-package-smoke] ${lane.name} runtime kept at ${runtimeDirectory}`);
    process.exitCode = result.status ?? 1;
    break;
  }
  await cleanupRuntime(runtimeDirectory);
}
