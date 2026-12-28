import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { killCliTree, spawnCli } from "../procs.ts";
import { earlyExitReport } from "./acp/exit-report.ts";
import { piLineReader } from "./pi-rpc.ts";

export interface PiListener {
  line(text: string): void;
  unwritable(): void;
  failed(error: NodeJS.ErrnoException): void;
  closed(report: string): void;
}

export interface PiProcess {
  child: ChildProcessWithoutNullStreams;
  scopeReadyPath?: string;
  listener?: PiListener;
  running(): boolean;
  end(): Promise<void>;
}

export function startPi(input: {
  cli: string;
  args: string[];
  systemPrompt?: string;
  cwd: string | undefined;
  env: Record<string, string | undefined>;
  mcp: { toolScope?: unknown; [setting: string]: unknown };
}): PiProcess {
  // The MCP config carries credentials: a 0600 temp file, never argv.
  const directory = mkdtempSync(join(tmpdir(), "tako-pi-mcp-"));
  const forget = () => {
    try {
      rmSync(directory, { recursive: true, force: true });
    } catch {}
  };
  const scopeReadyPath = input.mcp.toolScope !== undefined ? join(directory, "scope-ready.json") : undefined;
  const configPath = join(directory, "mcp.json"), promptPath = join(directory, "prompt.txt");
  const child = (() => {
    try {
      writeFileSync(configPath, JSON.stringify({ ...input.mcp, scopeReadyPath }), { mode: 0o600 });
      if (input.systemPrompt) writeFileSync(promptPath, input.systemPrompt, { mode: 0o600 });
      return spawnCli(input.cli, [...input.args, ...(input.systemPrompt ? ["--system-prompt", promptPath] : [])], { stdio: ["pipe", "pipe", "pipe"], cwd: input.cwd, env: { ...input.env, TAKO_MCP_CONFIG: configPath } }, "bot");
    } catch (error) {
      forget();
      throw error;
    }
  })();
  const report = earlyExitReport("pi", child.stderr);
  const pi: PiProcess = {
    child,
    scopeReadyPath,
    running: () => child.exitCode === null && child.signalCode === null,
    async end() {
      // The TERM grace lets Pi end the detached tool processes it started; a CLI that ignores TERM is killed after it.
      if (!await killCliTree(child)) throw new Error("Pi process termination could not be confirmed");
      forget();
    },
  };
  child.stdin.on("error", () => pi.listener?.unwritable());
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", piLineReader((line) => pi.listener?.line(line)));
  child.on("error", (error) => pi.listener?.failed(error));
  child.on("close", (code, signal) => {
    if (pi.listener) pi.listener.closed(report(code, signal));
    else forget();
  });
  return pi;
}
