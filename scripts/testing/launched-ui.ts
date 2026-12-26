import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";
import { driveUi } from "./drive-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const UI_BROWSER_INSTALLED = Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));

export const UI_E2E_ENABLED = process.env.TAKO_UI_E2E === "1" || UI_BROWSER_INSTALLED;
const FIRST_RUN_BROWSER_DOWNLOAD_MS = 600_000;
export const UI_LAUNCH_MS = UI_BROWSER_INSTALLED ? 180_000 : FIRST_RUN_BROWSER_DOWNLOAD_MS;

export interface UiInfo { ui: string; url: string; previewUrl: string; botId: string; dataDir: string; logPath: string }

export type LaunchedUi = Pick<ReturnType<typeof driveUi>, "ui" | "evaluate" | "snapshot"> & {
  info: UiInfo;
  running(): boolean;
  close(): Promise<number | null>;
};

export interface StartUiOptions {
  env?: NodeJS.ProcessEnv;
  launchMs?: number;
  /** A launch that runs out of time ends everything it started, not only itself. */
  ownGroup?: boolean;
}

export async function startUi(args: string[] = [], { env = {}, launchMs = UI_LAUNCH_MS, ownGroup = false }: StartUiOptions = {}): Promise<LaunchedUi> {
  // Windows ends a process on SIGINT without letting it clean up, so the stop is a message.
  const bootstrap = `import { launchUi } from ${JSON.stringify(new URL("./control-tako-ui.ts", import.meta.url).href)};
    process.on("message", () => process.emit("SIGINT"));
    try { await launchUi(${JSON.stringify(args)}); } finally { process.disconnect(); }`;
  const child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", bootstrap], {
    cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe", "ipc"], detached: ownGroup && process.platform !== "win32",
  });
  let stdout = "", stderr = "";
  child.stdout!.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr!.on("data", (chunk) => { stderr += String(chunk); });
  child.on("error", (error) => { stderr += error.message; });
  const close = async () => {
    if (child.connected) child.send("stop");
    await waitForExit(child, { graceMs: 30_000 });
    return child.exitCode;
  };
  const signalGroup = (signal: NodeJS.Signals) => {
    try { if (process.platform !== "win32") { process.kill(-child.pid!, signal); return; } } catch {}
    child.kill(signal);
  };
  const running = () => child.exitCode === null && child.signalCode === null;
  const handle = (): UiInfo | null => { try { return JSON.parse(stdout.slice(Math.max(0, stdout.search(/^\{/m)))); } catch { return null; } };
  const deadline = Date.now() + launchMs;
  let info = handle();
  while (!info) {
    const ended = !running();
    if (ended || Date.now() > deadline) {
      if (ownGroup && !ended) {
        signalGroup("SIGINT");
        setTimeout(() => signalGroup("SIGKILL"), 10_000).unref();
      } else await close();
      throw new Error(`${ended ? "the UI launcher exited" : `no UI after ${launchMs} ms`}: ${stderr}`);
    }
    await delay(250);
    info = handle();
  }
  const { ui, evaluate, snapshot } = driveUi(info.ui);
  return { info, ui, evaluate, snapshot, running, close };
}
