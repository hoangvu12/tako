//   DUSK_ELECTRON_E2E=1 xvfb-run -a pnpm exec vp test run scripts/testing/electron-desktop-commands.e2e.test.ts
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { findAction } from "../../apps/server/action-catalog/index.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { freePortBlock } from "../../apps/server/testing/ports.ts";
import { connect } from "./chat-gallery/cdp.ts";
import { REPO_ROOT } from "./preview-fixture.ts";

const enabled = process.env.DUSK_ELECTRON_E2E === "1";
if (!enabled) console.log("skipping the hidden desktop run: set DUSK_ELECTRON_E2E=1");

(enabled ? it : it.skip)("turns the bot dock off from the app's own window, and refuses a program that is not the app", async () => {
  const dir = mkdtempSync(join(tmpdir(), "duskbot-electron-commands-"));
  const home = join(dir, "home");
  const userData = join(dir, "electron");
  mkdirSync(home, { recursive: true });
  const port = await freePortBlock([0, 1]);
  const base = `http://127.0.0.1:${port}`;
  let log = "";
  let electron: ChildProcess | undefined;
  let devtools: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    writeFileSync(join(dir, "blank.html"), "<title>blank</title>");
    const binary = createRequire(join(REPO_ROOT, "package.json"))("electron") as unknown as string;
    electron = spawn(binary, [REPO_ROOT, `--user-data-dir=${userData}`, "--remote-debugging-port=0", "--use-mock-keychain", "--password-store=basic"], {
      cwd: REPO_ROOT,
      env: {
        PATH: process.env.PATH, HOME: home, USERPROFILE: home, TMPDIR: dir, DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY,
        DUSK_PORT: String(port), DUSK_DEV_OWN_SERVER: "1", DUSK_DEV_SERVER_WATCH: "0", DUSK_NO_TEST_BOTS: "1", DUSK_DATA_DIR: join(dir, "data"),
        ELECTRON_START_URL: `file://${join(dir, "blank.html")}`,
        NODE_OPTIONS: `--require ${join(REPO_ROOT, "scripts", "testing", "electron-hidden.cjs")}`,
        DUSK_LOG_DIR: join(dir, "logs"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    electron.stdout!.on("data", (chunk) => { log += chunk; });
    electron.stderr!.on("data", (chunk) => { log += chunk; });

    const running = () => { if (electron!.exitCode !== null) throw new Error(`the app exited (${electron!.exitCode}):\n${log.slice(-3000)}`); };
    const waitFor = (ready: () => boolean | Promise<boolean>) =>
      expect.poll(async () => { running(); return ready(); }, { timeout: 180_000, interval: 1_000, message: "the app never got ready" }).toBe(true);

    const portFile = join(userData, "DevToolsActivePort");
    await waitFor(() => existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n"));
    const devtoolsPort = readFileSync(portFile, "utf8").split("\n")[0]!;
    let windowUrl: string | undefined;
    await waitFor(async () => {
      const targets = await (await fetch(`http://127.0.0.1:${devtoolsPort}/json/list`)).json() as Array<{ type: string; url: string; webSocketDebuggerUrl: string }>;
      windowUrl = targets.find((target) => target.type === "page" && target.url.endsWith("/blank.html"))?.webSocketDebuggerUrl;
      return windowUrl !== undefined;
    });
    await waitFor(() => fetch(`${base}/api/health`).then((response) => response.ok, () => false));
    devtools = await connect(windowUrl!);
    await devtools.request("Page.navigate", { url: `${base}/api/health` });

    const dock = findAction("desktop.set-island-and-dock")!;
    const change = (input: object) => ({ method: dock.method, headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
    const call = async (input: object) => {
      const reply = await devtools!.request("Runtime.evaluate", {
        expression: `fetch(${JSON.stringify(base + dock.path)}, ${JSON.stringify(change(input))}).then(async (response) => ({ status: response.status, body: await response.json() }))`,
        awaitPromise: true, returnByValue: true,
      });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      return reply.result.value as { status: number; body: { state?: unknown; error?: string } };
    };
    const answer = await call({ dock: false });
    expect(answer, log.slice(-3000)).toMatchObject({ status: 200 });
    expect(answer.body.state).toMatchObject({ dock: false });
    expect(JSON.parse(readFileSync(join(userData, "ambient-prefs.json"), "utf8"))).toMatchObject({ dock: false });

    expect((await fetch(base + dock.path, change({ dock: true }))).status).toBe(403);
    expect(JSON.parse(readFileSync(join(userData, "ambient-prefs.json"), "utf8"))).toMatchObject({ dock: false });

    expect((await call({ dock: true })).body.state).toMatchObject({ dock: true });
    expect(JSON.parse(readFileSync(join(userData, "ambient-prefs.json"), "utf8"))).toMatchObject({ dock: true });
  } finally {
    devtools?.close();
    if (electron && electron.exitCode === null) { electron.kill("SIGTERM"); await waitForExit(electron).catch(() => undefined); }
  }
}, 300_000);
