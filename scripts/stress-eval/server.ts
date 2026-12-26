import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { free, serverEnv, startServer, stopServer, type Gateway } from "../memory-eval/sandbox.ts";

const taken = new Set<number>();

async function freePair(): Promise<number> {
  const start = Math.floor(Math.random() * 49);
  for (let i = 0; i < 49; i++) {
    const port = 8900 + 2 * ((start + i) % 49);
    if (taken.has(port)) continue;
    if ((await free(port)) && (await free(port + 1))) { taken.add(port); return port; }
  }
  throw new Error("no free port pair in 8900-8999");
}

export interface StressServer {
  url: string;
  root: string;
  dataDir: string;
  logPath: string;
  child: ChildProcess;
  close(keep?: boolean): Promise<void>;
}

export type Engine = "openai-compat" | "codex" | "opencode";

function instanceFor(engine: Engine, gateway: Gateway, models: string[], dataDir: string): Record<string, unknown> {
  if (engine === "codex") {
    mkdirSync(join(dataDir, "codex-home"), { recursive: true });
    return { driver: "codex", displayName: "Eval Codex", environment: { TAKO_COMPANY_API_KEY: gateway.key, CODEX_HOME: join(dataDir, "codex-home") }, config: { managed: { url: gateway.url, models } } };
  }
  if (engine === "opencode") return { driver: "opencodeGo", displayName: "Eval OpenCode" };
  return { driver: "openai-compat", displayName: "Eval gateway", config: { url: gateway.url, key: gateway.key, model: models[0] } };
}

export async function launchServer(repo: string, tmp: string, gateway: Gateway, models: string[], extraConfig: Record<string, unknown> = {}, reuseRoot?: string,
  options: { engine?: Engine; env?: Record<string, string> } = {}): Promise<StressServer> {
  const port = await freePair();
  mkdirSync(tmp, { recursive: true });
  const root = reuseRoot ?? mkdtempSync(join(tmp, "srv-"));
  const dataDir = join(root, "data");
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  if (!reuseRoot) writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    features: { smartSetupChoices: false },
    instances: { gw: instanceFor(options.engine ?? "openai-compat", gateway, models, dataDir) },
    ...extraConfig,
  }, null, 2), { mode: 0o600 });
  const logPath = join(root, "server.log");
  // agent-browser keeps its sockets under XDG_RUNTIME_DIR, and a Unix socket path has at most 103 bytes on macOS
  const sockets = mkdtempSync("/tmp/dsk-");
  const env: NodeJS.ProcessEnv = {
    ...serverEnv(root, port),
    XDG_RUNTIME_DIR: sockets,
    ...(process.env.TAKO_MODEL_DIR ? { TAKO_MODEL_DIR: process.env.TAKO_MODEL_DIR } : {}),
    ...options.env,
    // a live eval that means to run Codex or OpenCode: each has its own CODEX_HOME or HOME here, never the person's sign-in
    ...(options.engine && options.engine !== "openai-compat" ? { TAKO_ALLOW_REAL_ENGINES: "1" } : {}),
  };
  const url = `http://127.0.0.1:${port}`;
  const child = await startServer({ repo, url, logPath, env, readyMs: 120_000, pollMs: 300 });
  return {
    url, root, dataDir, logPath, child,
    async close(keep = false) {
      await stopServer(child);
      taken.delete(port);
      rmSync(sockets, { recursive: true, force: true });
      // an engine's own child (OpenCode) can still be writing for a moment after the server exits
      if (!keep) try { rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* left for the next tmp clean */ }
    },
  };
}
