import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { resolveAgentBrowserBinary } from "../../apps/server/browser-engine.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { runControlTako } from "../control-tako.ts";
import { UI_TOOLS_DIR } from "./control-tako-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const installed = Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env }));

export const UI_E2E_ENABLED = process.env.TAKO_UI_E2E === "1" || installed;
/** A first run downloads the browser. */
export const UI_LAUNCH_MS = installed ? 180_000 : 600_000;

export interface UiInfo { ui: string; url: string; previewUrl: string; botId: string; dataDir: string; logPath: string }

export interface LaunchedUi {
  info: UiInfo;
  ui(verb: string, ...args: string[]): Promise<Record<string, any>>;
  evaluate(js: string): Promise<any>;
  snapshot(): Promise<string>;
  /** Stops the app and resolves to its exit code. */
  close(): Promise<number | null>;
}

/** `control-tako ui launch` in a process of its own, ready to drive. */
export async function startUi(args: string[] = [], env: NodeJS.ProcessEnv = {}): Promise<LaunchedUi> {
  // Windows ends a process on SIGINT without letting it clean up, so the stop is a message.
  const bootstrap = `import { launchUi } from ${JSON.stringify(new URL("./control-tako-ui.ts", import.meta.url).href)};
    process.on("message", () => process.emit("SIGINT"));
    try { await launchUi(${JSON.stringify(args)}); } finally { process.disconnect(); }`;
  const child = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", bootstrap], {
    cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe", "ipc"],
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
  const handle = (): UiInfo | null => { try { return JSON.parse(stdout); } catch { return null; } };
  const deadline = Date.now() + UI_LAUNCH_MS;
  let info = handle();
  while (!info) {
    const ended = child.exitCode !== null || child.signalCode !== null;
    if (ended || Date.now() > deadline) {
      await close();
      throw new Error(`${ended ? "the UI launcher exited" : `no UI after ${UI_LAUNCH_MS} ms`}: ${stderr}`);
    }
    await delay(250);
    info = handle();
  }
  const { ui: handlePath } = info;
  const ui = (verb: string, ...rest: string[]) => runControlTako(["ui", verb, "--ui", handlePath, ...rest]) as Promise<Record<string, any>>;
  return { info, ui, evaluate: async (js) => (await ui("eval", "--js", js)).result, snapshot: async () => (await ui("snapshot")).snapshot, close };
}
