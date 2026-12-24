import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { linuxDisablesGpu } from "../apps/desktop/linux-gpu.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wayland = process.env.DUSK_SMOKE_WAYLAND === "1";
const hardDeath = process.env.DUSK_SMOKE_HARD_DEATH === "1";
const signalShutdown = process.env.DUSK_SMOKE_SIGNAL_SHUTDOWN === "1";
if (hardDeath && signalShutdown) throw new Error("the hard-death and signal-shutdown smokes are mutually exclusive");
const executable = path.resolve(
  process.env.DUSK_SMOKE_EXECUTABLE ?? path.join(root, "release", "linux-unpacked", "duskbot"),
);
if (!existsSync(executable)) throw new Error(`[smoke-linux-package] missing executable: ${executable}`);

const sandbox = mkdtempSync(path.join(tmpdir(), "dusk-linux-smoke-"));
const home = path.join(sandbox, "home");
const xdgConfig = path.join(sandbox, "config");
const xdgRuntime = path.join(sandbox, "runtime");
mkdirSync(path.join(home, ".duskbot"), { recursive: true });
mkdirSync(xdgConfig, { recursive: true });
mkdirSync(xdgRuntime, { recursive: true, mode: 0o700 });
chmodSync(xdgRuntime, 0o700);
writeFileSync(
  path.join(home, ".duskbot", "config.json"),
  JSON.stringify({ instances: { ghost: { driver: "not-a-real-driver", displayName: "Ghost" } } }),
);

const desktopEnv = {
  ...process.env,
  HOME: home,
  XDG_CONFIG_HOME: xdgConfig,
  XDG_RUNTIME_DIR: xdgRuntime,
  XDG_SESSION_TYPE: wayland ? "wayland" : "x11",
  XDG_CURRENT_DESKTOP: "GNOME",
  DUSK_SMOKE_TEST: "1",
};
if (hardDeath || signalShutdown) desktopEnv.DUSK_SMOKE_KEEP_OPEN = "1";
if (wayland) desktopEnv.WAYLAND_DISPLAY = "wayland-smoke";
else delete desktopEnv.WAYLAND_DISPLAY;

let output = "";
let smokeResult = null;
// The smoke runs with a disposable HOME and no interactive keyring. Keep
// Electron's credential backend inside that sandbox so a GNOME Keyring unlock
// prompt cannot block the headless renderer before did-finish-load.
const electronArgs = ["--password-store=basic"];
if (wayland) electronArgs.push("--ozone-platform=x11");
const child = spawn(executable, electronArgs, {
  cwd: root,
  detached: true,
  env: desktopEnv,
  stdio: ["ignore", "pipe", "pipe"],
});

for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    output += chunk;
    const match = output.match(/\[smoke\] renderer-ready (\{.*\})\r?\n/);
    if (match && !smokeResult) smokeResult = JSON.parse(match[1]);
  });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const processRunning = (processHandle) =>
  processHandle.exitCode === null && processHandle.signalCode === null;
const childRunning = () => processRunning(child);
async function until(probe, description) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const value = await probe().catch(() => null);
    if (value) return value;
    if (!childRunning()) {
      throw new Error(
        `Electron exited ${child.exitCode ?? child.signalCode} while waiting for ${description}.\n${output}`,
      );
    }
    await delay(100);
  }
  throw new Error(`timed out waiting for ${description}.\n${output}`);
}

async function waitForExit() {
  const deadline = Date.now() + 10_000;
  while (childRunning() && Date.now() < deadline) await delay(50);
  if (childRunning()) throw new Error(`Electron did not exit after its window closed.\n${output}`);
}

async function stopDetached(processHandle) {
  if (!processRunning(processHandle)) return;
  try {
    process.kill(-processHandle.pid, "SIGTERM");
  } catch {}
  const stopDeadline = Date.now() + 5_000;
  while (processRunning(processHandle) && Date.now() < stopDeadline) await delay(50);
  if (processRunning(processHandle)) {
    try {
      process.kill(-processHandle.pid, "SIGKILL");
    } catch {}
  }
}

async function stopProcess() {
  await stopDetached(child);
}

try {
  const result = await until(async () => smokeResult, "the packaged renderer smoke result");
  const { capabilities, health, location, title } = result;
  if (health?.app !== "duskbot" || health.static !== true) {
    throw new Error(`unexpected embedded health response: ${JSON.stringify(health)}`);
  }
  if (!/\bTako\b/.test(String(title))) throw new Error(`unexpected renderer title: ${title}`);
  if (capabilities.host.platform !== "linux") throw new Error("renderer did not report Linux");
  if (capabilities.host.session !== (wayland ? "wayland" : "x11")) {
    throw new Error(`renderer did not report the ${wayland ? "Wayland" : "X11"} contract`);
  }
  // on Linux the page listens and Fish Audio transcribes (apps/desktop/capabilities.cjs); Apple speech is Mac only
  if (capabilities.dictation.engine !== "fish-audio" || capabilities.dictation.onDevice) throw new Error("dictation on Linux must be Fish Audio, not on-device");
  if (result.hardwareAccelerationEnabled !== !linuxDisablesGpu({ env: desktopEnv })) {
    throw new Error("Linux package did not apply the GPU rule (off on NVIDIA or DUSK_LINUX_GPU=off) before startup");
  }
  const serverStopped = async () => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const answer = await fetch(new URL("/api/health", location)).catch(() => null);
      if (!answer?.ok) return true;
      await delay(50);
    }
    return false;
  };
  if (hardDeath) child.kill("SIGKILL");
  else if (signalShutdown) child.kill("SIGTERM");
  await waitForExit();
  if (!(await serverStopped())) throw new Error("the embedded server outlived Electron");

  if (hardDeath) {
    let restartOutput = "";
    const restart = spawn(executable, electronArgs, {
      cwd: root,
      detached: true,
      env: { ...desktopEnv, DUSK_SMOKE_KEEP_OPEN: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      for (const stream of [restart.stdout, restart.stderr]) {
        stream.setEncoding("utf8");
        stream.on("data", (chunk) => { restartOutput += chunk; });
      }
      const deadline = Date.now() + 40_000;
      while (processRunning(restart) && Date.now() < deadline) await delay(100);
      if (!restartOutput.includes("[smoke] renderer-ready") || restart.exitCode !== 0) {
        throw new Error(`Electron did not start and close normally after a hard death (${restart.exitCode ?? restart.signalCode}).\n${restartOutput}`);
      }
    } finally {
      await stopDetached(restart);
    }
  }
  const mode = hardDeath ? "hard death and restart" : signalShutdown ? "SIGTERM" : "closed window";
  console.log(`[smoke-linux-package] OK (${path.basename(executable)}, ${wayland ? "Wayland" : "X11"}, ${mode}): renderer, server and shutdown`);
} finally {
  await stopProcess();
  if (process.env.DUSK_KEEP_SMOKE_DIR !== "1") rmSync(sandbox, { recursive: true, force: true });
  else console.log(`[smoke-linux-package] kept ${sandbox}`);
}
