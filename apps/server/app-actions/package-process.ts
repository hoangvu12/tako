import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";

import { SERVER_ROOT, resolveProxy } from "../proxy-paths.ts";
import type { OffLimits, RunnerAnswer, RunnerInput, RunnerRequest } from "./runner-protocol.ts";

const TIME_LIMIT_MS = 120_000;
const MAX_ANSWER_BYTES = 80 * 1024 * 1024;
const RUNNER = resolveProxy("app-actions/runner");
// --permission also shuts off the network since Node 25: https://nodejs.org/api/cli.html#--allow-net
const ALLOW_NETWORK_ARGS = process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : [];

export type ProcessEnd = RunnerAnswer | { do: "ended"; how: "stopped" | "too-long" | "crashed" | "not-started" };

export function askPackage(main: string, folder: string, request: RunnerRequest, options: { signal?: AbortSignal; timeLimitMs?: number; offLimits?: OffLimits[] } = {}): Promise<ProcessEnd> {
  return new Promise((resolve) => {
    if (options.signal?.aborted) return resolve({ do: "ended", how: "not-started" });
    const asked = JSON.stringify({ ...request, offLimits: options.offLimits ?? [] } satisfies RunnerInput);
    const runner = realpathSync(RUNNER);
    const readable = [realpathSync(folder) + sep, runner, join(dirname(runner), "package.json"), join(realpathSync(SERVER_ROOT), "package.json")];
    const child = spawn(process.execPath, [
      "--permission", ...ALLOW_NETWORK_ARGS, ...readable.map((path) => `--allow-fs-read=${path}`),
      // node:sqlite opens files past --permission (Node 24)
      "--no-experimental-sqlite", "--max-old-space-size=512", "--no-warnings",
      runner, join(realpathSync(folder), main),
      // Electron reads .asar archives past --permission unless ELECTRON_NO_ASAR is set (Electron 43)
    ], { env: { ELECTRON_RUN_AS_NODE: "1", ELECTRON_NO_ASAR: "1" }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });

    const chunks: Buffer[] = [];
    let size = 0;
    let started = false;
    let how: "stopped" | "too-long" | "crashed" = "crashed";
    const end = (reason: typeof how) => { how = reason; child.kill("SIGKILL"); };
    const stop = () => end("stopped");
    const timer = setTimeout(() => end("too-long"), options.timeLimitMs ?? TIME_LIMIT_MS);
    options.signal?.addEventListener("abort", stop, { once: true });
    child.once("spawn", () => { started = true; });
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_ANSWER_BYTES) return end("crashed");
      chunks.push(chunk);
    });
    child.stdin.on("error", () => {});
    const settle = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", stop);
      if (!started) return resolve({ do: "ended", how: "not-started" });
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as RunnerAnswer); }
      catch { resolve({ do: "ended", how }); }
    };
    child.once("error", () => { if (!started) settle(); });
    child.once("close", settle);
    child.stdin.end(asked);
  });
}
