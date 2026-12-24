import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { freePortBlock } from "./testing/ports.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SERVER_DIR, "..", "..");
const DESKTOP_PARENT = pathToFileURL(join(SERVER_DIR, "testing", "desktop-parent.mjs")).href;
const WINDOWS = process.platform === "win32";

interface TestServer {
  appData: string;
  api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }>;
  stop(): Promise<void>;
}

async function startServer(launchedByApp?: { grant: object }): Promise<TestServer> {
  const home = mkdtempSync(join(tmpdir(), "dusk-this-pc-"));
  const data = join(home, ".duskbot");
  const staticDir = join(home, "static");
  const appData = join(home, "AppData", "Local");
  const grantFile = join(home, "cua-connection.json");
  mkdirSync(data, { recursive: true });
  mkdirSync(appData, { recursive: true });
  mkdirSync(join(staticDir, "assets"), { recursive: true });
  writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>winuse test</title>");
  writeFileSync(join(staticDir, "assets", "smoke.css"), "body{}");
  if (launchedByApp) writeFileSync(grantFile, JSON.stringify(launchedByApp.grant));
  writeFileSync(join(data, "config.json"), JSON.stringify({ instances: {} }));
  const port = await freePortBlock([0, 1, 2]);
  const base = `http://127.0.0.1:${port}`;
  let output = "";
  const child: ChildProcess = spawn(process.execPath, [...(launchedByApp ? ["--import", DESKTOP_PARENT] : []), join(SERVER_DIR, "index.ts")], {
    cwd: ROOT,
    env: {
      DUSK_DISABLE_MODEL_CATALOG_FETCH: "1",
      PATH: dirname(process.execPath),
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: home,
      USERPROFILE: home,
      LOCALAPPDATA: appData,
      DUSK_PORT: String(port),
      DUSK_WEBHOOK_PORT: String(port + 1),
      DUSK_LINK_PORT: String(port + 2),
      DUSK_STATIC_DIR: staticDir,
      ...(launchedByApp ? { DUSK_TEST_DESKTOP_CUA_CONNECTION: grantFile } : {}),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.on("data", (chunk) => (output += chunk));
  child.stderr!.on("data", (chunk) => (output += chunk));
  const stop = async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  };
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null || Date.now() >= deadline) {
      await stop();
      throw new Error(`server never became healthy (exit ${child.exitCode}): ${output}`);
    }
    try {
      if ((await fetch(`${base}/api/health`)).status === 200) break;
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return { appData, api, stop };
}

function installWinuse(server: TestServer): void {
  const exe = join(server.appData, "winuse", "winuse.exe");
  mkdirSync(dirname(exe), { recursive: true });
  writeFileSync(exe, "");
}

describe("winuse as this PC's computer, on a server the app did not launch", { timeout: 60_000 }, () => {
  let server: TestServer;
  beforeAll(async () => { server = await startServer(); }, 30_000);
  afterAll(async () => { await server?.stop(); });

  it("tells the app this computer is no place for bots on a server the desktop app did not launch", async () => {
    const config = await server.api("GET", "/api/config");
    expect(config.status).toBe(200);
    expect(config.body.offersThisComputer).toBe(false);
  });

});

describe("winuse as this PC's computer, in the app's own server when the app's driver is unavailable", { timeout: 60_000 }, () => {
  let server: TestServer;
  beforeAll(async () => { server = await startServer({ grant: { mode: "unavailable", reason: "cua-driver binary not found" } }); }, 30_000);
  afterAll(async () => { await server?.stop(); });

  it.runIf(WINDOWS)("tells the app whether winuse is installed", async () => {
    expect((await server.api("GET", "/api/config")).body.thisComputerWinuse).toEqual({ installed: false });
    installWinuse(server);
    expect((await server.api("GET", "/api/config")).body.thisComputerWinuse).toEqual({ installed: true });
  });

  it.runIf(!WINDOWS)("tells the app nothing about winuse off Windows", async () => {
    const config = await server.api("GET", "/api/config");
    expect(config.status).toBe(200);
    expect(config.body.thisComputerWinuse).toBeUndefined();
  });

  it("offers this computer to the app that launched it", async () => {
    expect((await server.api("GET", "/api/config")).body.offersThisComputer).toBe(true);
  });
});
