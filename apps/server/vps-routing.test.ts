// A fake `docker` on TAKO_EXTRA_PATH stands in for the VPS (the server runs in its own process): argv in, canned inspect JSON out, every call logged.
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import { vpsContainerName } from "./vps-computer.ts";
import { CONTROL_BUSY } from "./control-client.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { teamComputerOwner } from "./team-computers.ts";
import { workerPort } from "./testing/worker-port.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { FAKE_SSH_RUNS_DOCKER_ON_BOX } from "../../scripts/testing/fake-ssh-box.ts";
import { askMountedComputer, LOOK } from "./testing/mounted-computer.ts";
import { FAKE_AGENT_DESKTOP, FAKE_DESKTOP_IMAGE, fakeBotDesktop } from "../../scripts/testing/fake-bot-desktop.ts";
import { BOT_DESKTOP_IMAGE, BOT_DESKTOP_LABEL } from "../../packages/shared/bot-desktop.ts";

const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const FAKE_CLI = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const PORT = workerPort();
const BASE = `http://127.0.0.1:${PORT}`;
const CONTAINER_ID = "b".repeat(64);
/** Shortened, but past the 2 s after which the bridges' old control client told the model a person had taken control. */
const CALL_WAIT_MS = 3_000;
const BOT_NAME_NOT_ECHO = "Routing bot";

// the fake docker is a POSIX shell script, like every process fixture here
const posixOnly = describe.skipIf(process.platform === "win32");

const FAKE_DOCKER = `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
server=$(printf '%s' "$2" | sed 's|ssh://||')
if [ -f "$FAKE_DOCKER_DIR/unreachable.$server" ]; then echo "ssh: Could not resolve hostname $server: nodename nor servname provided, or not known" >&2; exit 255; fi
if [ -f "$FAKE_DOCKER_DIR/hold" ]; then
  : > "$FAKE_DOCKER_DIR/started"
  while [ -f "$FAKE_DOCKER_DIR/hold" ]; do sleep 0.05; done
fi
case "$*" in
  *" exec "*" mcp "*) exec "$FAKE_NODE" "$FAKE_DESKTOP" "$server" mcp --headed ;;
  *" exec "*"tako-probe"*) : ;;
  *" exec "*"ImageGrab"*)
    : > "$FAKE_DOCKER_DIR/capture-started"
    while [ -f "$FAKE_DOCKER_DIR/hold-capture" ]; do sleep 0.05; done
    if [ -f "$FAKE_DOCKER_DIR/fail-capture" ]; then echo "fixture capture failed" >&2; exit 1; fi
    cat "$FAKE_DOCKER_DIR/screenshot.b64" ;;
  *" network inspect "*) echo "No such network" >&2; exit 1 ;;
  *" network create "*|*" run --rm "*|*" info "*|*" ps "*|*" update "*|*" rename "*) : ;;
  *" run "*)
    if [ -f "$FAKE_DOCKER_DIR/fail-run" ]; then echo "fixture desktop could not be made" >&2; exit 125; fi
    # container-missing holds "missing" (every container) or the one name that is missing
    if [ "$(cat "$FAKE_DOCKER_DIR/container-missing" 2>/dev/null)" = "missing" ] || printf '%s' "$*" | grep -qF -- "--name $(cat "$FAKE_DOCKER_DIR/container-missing" 2>/dev/null) "; then rm -f "$FAKE_DOCKER_DIR/container-missing"; fi ;;
  *" start "*) sed 's/"Running":false/"Running":true/' "$FAKE_DOCKER_DIR/container.json.tpl" > "$FAKE_DOCKER_DIR/container.next"; mv "$FAKE_DOCKER_DIR/container.next" "$FAKE_DOCKER_DIR/container.json.tpl" ;;
  *" container ls "*)
    alias=$(printf '%s' "$2" | sed 's|ssh://||')
    if [ -f "$FAKE_DOCKER_DIR/inventory-empty" ]; then :;
    elif [ -f "$FAKE_DOCKER_DIR/container.name.$alias" ]; then echo "${CONTAINER_ID}";
    elif ls "$FAKE_DOCKER_DIR"/container.name.* >/dev/null 2>&1; then :;
    else echo "${CONTAINER_ID}"; fi ;;
  *" container inspect "*)
    alias=$(printf '%s' "$2" | sed 's|ssh://||')
    if [ -f "$FAKE_DOCKER_DIR/container.name.$alias" ]; then name=$(cat "$FAKE_DOCKER_DIR/container.name.$alias"); else name=$(cat "$FAKE_DOCKER_DIR/container.name"); fi
    sed "s|__NAME__|$name|g" "$FAKE_DOCKER_DIR/container.json.tpl" ;;
  *" image inspect "*)
    if [ -f "$FAKE_DOCKER_DIR/fail-inspect-once" ]; then
      rm "$FAKE_DOCKER_DIR/fail-inspect-once"
      echo "ssh: connection reset by peer" >&2
      exit 1
    fi
    cat "$FAKE_DOCKER_DIR/image.json" ;;
  *" rm -f "*) : ;;
  *" inspect "*)
    for arg in "$@"; do name="$arg"; done
    if [ -f "$FAKE_DOCKER_DIR/container-missing" ] && { [ "$(cat "$FAKE_DOCKER_DIR/container-missing")" = "missing" ] || [ "$(cat "$FAKE_DOCKER_DIR/container-missing")" = "$name" ]; }; then echo "No such container" >&2; exit 1; fi
    alias=$(printf '%s' "$2" | sed 's|ssh://||')
    if [ -f "$FAKE_DOCKER_DIR/container.name.$alias" ]; then printf '%s' "$name" > "$FAKE_DOCKER_DIR/container.name.$alias"; else printf '%s' "$name" > "$FAKE_DOCKER_DIR/container.name"; fi
    sed "s|__NAME__|$name|g" "$FAKE_DOCKER_DIR/container.json.tpl" ;;
  *) echo "unexpected docker invocation: $*" >&2; exit 64 ;;
esac
`;

posixOnly("VPS turn routing e2e (fake ACP fleet + fake docker over SSH)", () => {
  let child: ChildProcess;
  let home: string;
  let stderr = "";
  let gateFile: string;
  let acpDump: string;
  // A second engine with its own gate: a teammate that stays mid-turn while the VPS bot answers it.
  let askerGate: string;
  let askerDump: string;
  let dockerLog: string;
  const installBots = new Set<string>();

  type ApiBody = Record<string, unknown>;

  const api = async (method: string, path: string, body?: ApiBody): Promise<{ status: number; body: any }> => {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };

  const botById = async (id: string) =>
    (await api("GET", "/api/bots")).body.bots.find((b: any) => b.id === id);

  const until = async (probe: () => Promise<boolean>, what: string, timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (await probe()) return;
      if (Date.now() > deadline) throw new Error(`${what} never happened. stderr: ${stderr.slice(-2000)}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  const turnComputer = async (botId: string) => {
    const dump = `${acpDump}.mcp.${botId}.json`;
    await until(async () => existsSync(dump), "the turn's mounted tools");
    return (JSON.parse(readFileSync(dump, "utf8")) as Array<{ name: string; args: string[]; env: Array<{ name: string; value: string }> }>).find((row) => row.name === "computer");
  };
  const callTurnComputer = async (botId: string) => {
    const computer = await turnComputer(botId);
    expect(computer, "the turn was offered the computer's tools").toBeTruthy();
    return askMountedComputer(computer!, "tools/call", LOOK);
  };
  const driverSessions = (calls: string) => calls.split("\n").filter((line) => / exec /.test(line) && / mcp( |$)/.test(line)).join("\n");

  beforeAll(async () => {
    chmodSync(FAKE_CLI, 0o755);
    home = mkdtempSync(join(tmpdir(), "tako-vps-routing-"));
    mkdirSync(join(home, ".tako"), { recursive: true });
    const fakeBin = join(home, "fakebin");
    mkdirSync(fakeBin, { recursive: true });
    gateFile = join(home, "turn.gate");
    acpDump = join(home, "acp.dump.json");
    askerGate = join(home, "asker.gate");
    askerDump = join(home, "asker.dump.json");
    dockerLog = join(fakeBin, "docker.log");

    writeFileSync(join(fakeBin, "docker"), FAKE_DOCKER, { mode: 0o755 });
    chmodSync(join(fakeBin, "docker"), 0o755);
    // Only the viewer's local listening socket is simulated; no SSH network or real VPS is contacted.
    writeFileSync(join(fakeBin, "ssh"), `#!${process.execPath}
import { createServer } from 'node:net';
${FAKE_SSH_RUNS_DOCKER_ON_BOX}const args = process.argv.slice(2);
const forward = args[args.indexOf('-L') + 1];
const port = Number(forward.split(':')[1]);
createServer(socket => socket.end()).listen(port, '127.0.0.1');
`, { mode: 0o755 });
    writeFileSync(join(fakeBin, "image.json"), JSON.stringify([FAKE_DESKTOP_IMAGE]));
    writeFileSync(join(fakeBin, "container.json.tpl"), JSON.stringify([fakeBotDesktop("__NAME__", CONTAINER_ID)]));
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(600),
      Buffer.from("IEND", "ascii"),
    ]);
    writeFileSync(join(fakeBin, "screenshot.b64"), png.toString("base64"));
    writeFileSync(dockerLog, "");

    writeFileSync(
      join(home, ".tako", "config.json"),
      JSON.stringify({
        // the echo engine repeats its prompt, and the warm style's "You're right" example would make every turn carry on
        talkingStyle: "casual",
        newBotDefaults: { profile: { name: BOT_NAME_NOT_ECHO } },
        instances: {
          vps: {
            driver: "grokAgent",
            environment: { FAKE_ACP_MODE: "echo-gated", FAKE_ACP_GATE_FILE: gateFile, FAKE_ACP_DUMP: acpDump },
            config: { cli: FAKE_CLI, fullAuto: true },
          },
          asker: {
            driver: "grokAgent",
            environment: { FAKE_ACP_MODE: "echo-gated", FAKE_ACP_GATE_FILE: askerGate, FAKE_ACP_DUMP: askerDump },
            config: { cli: FAKE_CLI, fullAuto: true },
          },
        },
      }),
    );

    const env: NodeJS.ProcessEnv = {
      TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
      HOME: home,
      USERPROFILE: home,
      TAKO_PORT: String(PORT),
      TAKO_EXTRA_PATH: fakeBin,
      FAKE_DOCKER_DIR: fakeBin,
      FAKE_DOCKER_LOG: dockerLog,
      FAKE_NODE: process.execPath,
      FAKE_DESKTOP: FAKE_AGENT_DESKTOP,
      TAKO_COMPUTER_CALL_WAIT_MS: String(CALL_WAIT_MS),
      TAKO_CLOUD_COMPUTER_IDLE_MS: "1500",
      // the server runs outside the test runner's env, so it would fetch the 50 MB embedding model on the first turn
      TAKO_MEMORY_EMBED: "0",
    };
    if (process.env.PATH) env.PATH = process.env.PATH;
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, "..", ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stderr!.on("data", (c) => (stderr += c));

    const deadline = Date.now() + 20_000;
    for (;;) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) break;
      } catch {
      }
      if (Date.now() > deadline) throw new Error(`server never came up. stderr:\n${stderr}`);
      if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}. stderr:\n${stderr}`);
      await new Promise((r) => setTimeout(r, 150));
    }
    for (const bot of (await api("GET", "/api/bots?messages=0")).body.bots as Array<{ id: string }>) installBots.add(bot.id);
  }, hostTimeout(40_000));

  // Every test starts with no bot left from the one before: a bot still running (a switched turn, a queued wake) or still
  // set up for a VPS otherwise takes the shared fake engine's dump, the fake docker state and the computer lock from the
  // next test, which then fails or passes by timing.
  afterEach(async () => {
    writeFileSync(gateFile, "open");
    writeFileSync(askerGate, "open");
    // the install's own bot (the Chief of Staff, which cannot be deleted) is no test's
    const bots = async () => ((await api("GET", "/api/bots?messages=0")).body.bots as Array<{ id: string; busy?: boolean }>)
      .filter((bot) => !installBots.has(bot.id));
    for (const bot of await bots()) await api("POST", `/api/bots/${bot.id}/interrupt`, {});
    await until(async () => (await bots()).every((bot) => !bot.busy), "every test bot's turn to end");
    for (const bot of await bots()) await api("DELETE", `/api/bots/${bot.id}`);
    await until(async () => (await bots()).length === 0, "every test bot to be deleted");
  }, hostTimeout(60_000));

  afterAll(async () => {
    await waitForExit(child, { signal: "SIGTERM" });
    await removeTempDir(home);
  });

  it("routes a fresh install's Auto and cloud bots to one workspace computer whose screens wake on demand", async () => {
    expect(JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8")).vps).toEqual({ mode: "shared" });
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps" } })).status).toBe(200);
    const auto = (await api("POST", "/api/bots")).body.bot;
    const cloud = (await api("POST", "/api/bots")).body.bot;
    const offset = readFileSync(dockerLog, "utf8").length;
    try {
      const status = await api("GET", `/api/bots/${auto.id}/computer`);
      expect(status.status, JSON.stringify(status.body)).toBe(200);
      const shared = status.body.teamComputer;
      expect(shared).toMatchObject({ scope: "workspace" });
      expect(status.body).toMatchObject({ backend: "vps", container_name: vpsContainerName(teamComputerOwner(shared.id)), container: "running",
        ready: false, state: "stopped", viewerKey: "unallocated" });
      expect((await api("GET", `/api/bots/${cloud.id}/computer`)).body.teamComputer?.id).toBe(shared.id);
      expect(readFileSync(dockerLog, "utf8").slice(offset)).not.toMatch(/ssh:\/\/production-vps (run|start|stop|rm|pull|build) /);
      expect((await api("PUT", "/api/config", { vps: { mode: "per-bot" } })).status).toBe(200);
      const own = await api("GET", `/api/bots/${auto.id}/computer`);
      expect(own.body.teamComputer).toBeUndefined();
      expect(own.body.container_name).toBe(vpsContainerName(auto.id));
    } finally {
      await api("PUT", "/api/config", { vps: { mode: "per-bot" } });
    }
  });

  it("recovers a transient VPS inspection failure through the real status route without provisioning", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" });
    const marker = join(dirname(dockerLog), "fail-inspect-once");
    const offset = readFileSync(dockerLog, "utf8").length;
    writeFileSync(marker, "fail once");
    try {
      const result = await api("GET", `/api/bots/${bot.id}/computer`);
      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({ backend: "vps", ready: true, container: "running" });
      const calls = readFileSync(dockerLog, "utf8").slice(offset);
      expect(calls.match(/ image inspect /g)).toHaveLength(2);
      expect(calls).not.toMatch(/ssh:\/\/production-vps (run|start|stop|rm|pull|build) /);
    } finally { rmSync(marker, { force: true }); }
  });

  it("shows a v1 managed desktop as updating by itself, and puts it back unused when its replacement cannot be made", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    const failRun = join(dirname(dockerLog), "fail-run"), containerFile = join(dirname(dockerLog), "container.json.tpl");
    const originalContainer = readFileSync(containerFile, "utf8");
    const old = JSON.parse(originalContainer)[0];
    old.Config.Labels[BOT_DESKTOP_LABEL] = "1";
    old.Config.Image = "ghcr.io/hoangvu12/tako-desktop:v1";
    Object.assign(old, { Image: `sha256:${"e".repeat(64)}`, State: { Running: false } });
    writeFileSync(containerFile, JSON.stringify([old]));
    writeFileSync(failRun, "fail");
    const offset = readFileSync(dockerLog, "utf8").length;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" })).status).toBe(200);
      const status = await api("GET", `/api/bots/${bot.id}/computer`);
      expect(status.status).toBe(200);
      expect(status.body).toMatchObject({ backend: "vps", image_ref: BOT_DESKTOP_IMAGE, managed: true, ready: false, mounts: "none", outdated: true });
      expect(status.body.problem).not.toMatch(/\d|version \d|Replace the desktop|managed computer/);
      const woken = await api("POST", `/api/bots/${bot.id}/computer/provision`, {});
      expect(woken.status, JSON.stringify(woken.body)).toBeGreaterThanOrEqual(400);
      expect((await api("GET", `/api/bots/${bot.id}/computer`)).body).toMatchObject({ ready: false, container: "stopped", outdated: true });
      const name = vpsContainerName(bot.id);
      const calls = readFileSync(dockerLog, "utf8").slice(offset);
      expect(calls).toContain(`rename ${CONTAINER_ID} ${name}-previous`);
      expect(calls).toContain(`rename ${name}-previous ${name}`);
      expect(calls).not.toMatch(/ssh:\/\/production-vps (start|pull|build) /);
    } finally {
      rmSync(failRun, { force: true }); writeFileSync(containerFile, originalContainer);
    }
  });

  it.each([
    {
      settings: "customized resources and operator restart",
      hostConfig: {
        Memory: 8 * 1024 * 1024 * 1024, MemorySwap: 16 * 1024 * 1024 * 1024,
        NanoCpus: 3_000_000_000, PidsLimit: 1024, ShmSize: 1024 * 1024 * 1024,
        OomKillDisable: true, RestartPolicy: { Name: "on-failure", MaximumRetryCount: 3 },
      },
    },
    {
      settings: "unlimited resources and legacy restart no",
      hostConfig: {
        Memory: 0, MemorySwap: -1, NanoCpus: 0, PidsLimit: 0, ShmSize: 64 * 1024 * 1024,
        OomKillDisable: false, RestartPolicy: { Name: "no", MaximumRetryCount: 0 },
      },
    },
  ])("reuses the existing VPS with $settings through status and turn routing", async ({ hostConfig }) => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    const template = join(dirname(dockerLog), "container.json.tpl");
    const original = readFileSync(template, "utf8");
    const container = JSON.parse(original);
    Object.assign(container[0].HostConfig, hostConfig);
    const configured = JSON.stringify(container);
    writeFileSync(template, configured);
    rmSync(gateFile, { force: true });
    rmSync(`${acpDump}.mcp.${bot.id}.json`, { force: true });
    const offset = readFileSync(dockerLog, "utf8").length;
    try {
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        cloudBackend: "vps", modelSelection: { instanceId: "vps", model: "fake-model" },
      })).status).toBe(200);
      const status = await api("GET", `/api/bots/${bot.id}/computer`);
      expect(status.status).toBe(200);
      expect(status.body).toMatchObject({ backend: "vps", ready: true, security: "hardened", container: "running" });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Use the existing VPS desktop" })).status).toBe(202);
      await callTurnComputer(bot.id);
      writeFileSync(gateFile, "open");
      await until(async () => {
        const saved = await botById(bot.id);
        return !saved.busy && saved.messages.some((message: any) => message.text?.startsWith("echo: "));
      }, "the turn on the customized VPS");
      const calls = readFileSync(dockerLog, "utf8").slice(offset);
      expect(driverSessions(calls)).toContain(CONTAINER_ID);
      expect(calls).not.toMatch(/ssh:\/\/production-vps (run|start|stop|rm|pull|build|update) /);
      expect(readFileSync(template, "utf8")).toBe(configured);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      writeFileSync(template, original);
    }
  }, hostTimeout(30_000));

  it("shares a canceled preview with retries and opens control without racing destructive actions", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" });
    const fixtureDir = dirname(dockerLog);
    const hold = join(fixtureDir, "hold-capture");
    const started = join(fixtureDir, "capture-started");
    const failed = join(fixtureDir, "fail-capture");
    const captures = () => readFileSync(dockerLog, "utf8").split("\n").filter(line => line.includes("ImageGrab.grab(")).length;
    const path = `/api/bots/${bot.id}/computer`;
    let retries: Array<Promise<{ status: number; body: any }>> = [];
    try {
      writeFileSync(hold, "hold");
      rmSync(started, { force: true });
      const before = captures();
      const cancel = new AbortController();
      const first = fetch(`${BASE}${path}/screenshot`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}", signal: cancel.signal,
      });
      await until(async () => existsSync(started), "the pending preview");
      cancel.abort();
      await expect(first).rejects.toThrow();
      retries = [api("POST", `${path}/screenshot`, {}), api("POST", `${path}/screenshot`, {})];

      for (const action of ["provision", "sleep", "remove"]) {
        const blocked = await api("POST", `${path}/${action}`, {});
        expect(blocked.status, action).toBe(409);
        expect(blocked.body.error).toMatch(/preview.*refreshing/);
      }
      expect((await api("DELETE", `/api/bots/${bot.id}`)).status).toBe(409);
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } })).status).toBe(409);

      expect((await api("POST", `${path}/control`, { action: "take" })).status).toBe(200);
      const joined = await api("POST", `${path}/join`, {});
      expect(joined.status, JSON.stringify(joined.body)).toBe(200);
      expect(joined.body.joinUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/vnc\.html#/);
      expect(captures() - before).toBe(1);
      rmSync(hold, { force: true });
      for (const result of await Promise.all(retries)) {
        expect(result.status).toBe(200);
        expect(result.body).toMatchObject({ format: "png", png: expect.any(String) });
      }
      expect(captures() - before).toBe(1);

      writeFileSync(failed, "fail");
      const failure = await api("POST", `${path}/screenshot`, {});
      expect(failure.status).toBe(500);
      expect(failure.body.error).toMatch(/fixture capture failed/);
      rmSync(failed, { force: true });
      expect((await api("POST", `${path}/screenshot`, {})).status).toBe(200);
    } finally {
      rmSync(hold, { force: true });
      rmSync(failed, { force: true });
      await Promise.allSettled(retries);
      await api("POST", `${path}/viewer-close`, {});
      await api("POST", `${path}/control`, { action: "release" });
    }
  }, hostTimeout(30_000));

  it("keeps an idle VPS running after screenshots and human control across the idle window", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" })).status).toBe(200);
    const path = `/api/bots/${bot.id}/computer`;
    const offset = readFileSync(dockerLog, "utf8").length;
    expect((await api("POST", `${path}/screenshot`, {})).status).toBe(200);
    expect((await api("POST", `${path}/control`, { action: "take" })).body.held).toBe(true);
    expect((await api("POST", `${path}/control`, { action: "release" })).body.held).toBe(false);
    expect((await botById(bot.id)).busy).toBeFalsy();
    await new Promise((resolve) => setTimeout(resolve, 4500));
    expect((await botById(bot.id)).busy).toBeFalsy();
    expect((await api("GET", path)).body.ready).toBe(true);
    expect(readFileSync(dockerLog, "utf8").slice(offset)).not.toMatch(/ssh:\/\/production-vps (?:stop|rm|kill|pause) /);
  }, hostTimeout(15_000));

  it.each(["pinned to its cloud desktop", "free to pick"])("answers a turn %s during a slow preview without waiting on it, with the computer's tools offered", async place => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps", modelSelection: { instanceId: "vps", model: "fake-model" } })).status).toBe(200);
    if (place !== "free to pick") expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { surface: "cloud" })).status).toBe(200);
    const fixtureDir = dirname(dockerLog);
    const hold = join(fixtureDir, "hold-capture");
    const started = join(fixtureDir, "capture-started");
    writeFileSync(gateFile, "open");
    rmSync(`${acpDump}.mcp.${bot.id}.json`, { force: true });
    rmSync(started, { force: true });
    writeFileSync(hold, "hold");
    const preview = api("POST", `/api/bots/${bot.id}/computer/screenshot`, {});
    try {
      await until(async () => existsSync(started), "the slow preview");
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Check the VPS after its screen refresh" })).status).toBe(202);
      await until(async () => {
        const saved = await botById(bot.id);
        return !saved.busy && saved.messages.some((message: any) => message.text?.startsWith("echo: "));
      }, "the turn, while the preview still holds the computer");
      expect(existsSync(hold), "the preview was still running").toBe(true);
      expect(JSON.stringify((await botById(bot.id)).messages)).not.toContain("the VPS is being prepared");
      expect(await turnComputer(bot.id)).toBeTruthy();
      rmSync(hold, { force: true });
      expect((await preview).status).toBe(200);
    } finally {
      rmSync(hold, { force: true });
      await preview;
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
    }
  }, 120_000);

  it.each(["stopped", "missing"])(
    "lets Auto discover a %s VPS and start or create it through its chat tool",
    async state => {
      await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } });
      const bot = (await api("POST", "/api/bots")).body.bot;
      const template = join(dirname(dockerLog), "container.json.tpl");
      const missing = join(dirname(dockerLog), "container-missing");
      const original = readFileSync(template, "utf8");
      try {
        if (state === "stopped") writeFileSync(template, original.replace('"Running":true', '"Running":false'));
        // only this bot's container is missing: an earlier case's bot that wakes now must not make it exist
        else if (state === "missing") writeFileSync(missing, vpsContainerName(bot.id));
        writeFileSync(join(dirname(dockerLog), "container.name"), vpsContainerName(bot.id));
        rmSync(gateFile, { force: true }); rmSync(`${acpDump}.mcp.json`, { force: true });
        await api("PATCH", `/api/bots/${bot.id}`, { browser: false, cloudBackend: "vps", computer: null, autoStartVps: false,
          modelSelection: { instanceId: "vps", model: "fake-model" } });
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Open Chrome on the available remote VM" })).status).toBe(202);
        // every session on the shared fake engine writes the plain dump (an earlier case's bot waking, a side job), so this
        // reads the copy kept for this bot's own sessions
        const ownDump = `${acpDump}.mcp.${bot.id}.json`;
        const turnTools = () => { try { return JSON.parse(readFileSync(ownDump, "utf8")) as any[]; } catch { return null; } };
        await until(async () => turnTools() !== null, "the discovery turn");
        const first = turnTools()!;
        expect(first.find((tool: { name: string }) => tool.name === "computer"), "its tools are offered before anything looks at it").toBeTruthy();
        const agents = first.find((tool: { name: string }) => tool.name === "agents");
        const token = agents.env.find((entry: { name: string }) => entry.name === "TAKO_COMMS_TOKEN").value;
        const availability = await (await fetch(`${BASE}/api/internal/computer/select`, { headers: { authorization: `Bearer ${token}` } })).json() as any;
        expect(availability.options.find((option: any) => option.surface === "cloud")).toMatchObject({ available: true, ready: false,
          canStart: state !== "missing", canCreate: state === "missing" });
        const before = readFileSync(dockerLog, "utf8").length;
        const commandsSince = () => readFileSync(dockerLog, "utf8").slice(before).split("\n")
          // a start names the container by id, which every fixture container shares; a run names it, so another bot's run is not this one's
          .filter((line) => line.includes(" start ") || line.includes(vpsContainerName(bot.id))).join("\n");
        const selected = await fetch(`${BASE}/api/internal/computer/select`, { method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ surface: "auto" }) });
        expect(await selected.json()).toMatchObject({ status: "ready", surface: "cloud" });
        await until(async () => commandsSince().includes(state === "missing" ? " run " : " start "), "the picked VPS");
        writeFileSync(gateFile, "open");
        await until(async () => !(await botById(bot.id))?.busy, "the turn's end");
        const commands = commandsSince();
        expect(commands).not.toMatch(/ssh:\/\/production-vps (?:pull|build) /);
        if (state !== "missing") expect(commands).not.toContain(" run ");
        const saved = await botById(bot.id);
        expect(saved.messages.filter((message: { role: string; kind: string }) => message.role === "user" && message.kind === "text")).toHaveLength(1);
      } finally {
        writeFileSync(gateFile, "open");
        await api("POST", `/api/bots/${bot.id}/interrupt`, {});
        rmSync(missing, { force: true });
        writeFileSync(template, original);
      }
    },
    45_000,
  );

  it("shares one VPS desktop and lock across Auto teammates without granting an outsider access", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot", independentScreens: false } })).status).toBe(200);
    const first = (await api("POST", "/api/bots")).body.bot;
    const second = (await api("POST", "/api/bots")).body.bot;
    const outsider = (await api("POST", "/api/bots")).body.bot;
    const teamId = randomUUID();
    const sharedName = vpsContainerName(teamComputerOwner(teamId));
    rmSync(gateFile, { force: true });
    rmSync(askerGate, { force: true });
    rmSync(`${acpDump}.mcp.${first.id}.json`, { force: true });
    rmSync(`${askerDump}.mcp.${second.id}.json`, { force: true });
    const mounted = (dump: string, botId: string) => {
      const rows = JSON.parse(readFileSync(`${dump}.mcp.${botId}.json`, "utf8")) as Array<{ name: string; env: Array<{ name: string; value: string }> }>;
      return rows.find((row) => row.name === "computer")!;
    };
    try {
      for (const [bot, instanceId] of [[first, "vps"], [second, "asker"]] as const) {
        expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: null, cloudBackend: "vps", modelSelection: { instanceId, model: "fake-model" } })).status).toBe(200);
      }
      expect((await api("POST", "/api/sidebar-sections", { name: "Shared VPS research", botIds: [first.id, second.id] })).status).toBe(200);
      const created = await api("POST", "/api/team-computers", { name: "Research desktop", requestId: teamId, acknowledgeCost: true });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect((await api("PATCH", `/api/team-computers/${teamId}`, { section: "Shared VPS research", acknowledgeSharedAccess: true })).status).toBe(200);
      for (const bot of [first, second]) {
        const status = await api("GET", `/api/bots/${bot.id}/computer`);
        expect(status.body, JSON.stringify(status)).toMatchObject({ backend: "vps", container_name: sharedName, teamComputer: { id: teamId } });
      }
      const outside = await api("GET", `/api/bots/${outsider.id}/computer`);
      expect(outside.body.teamComputer).toBeUndefined();
      expect(outside.body.container_name).not.toBe(sharedName);

      expect((await api("POST", `/api/bots/${first.id}/messages`, { text: "Use our shared research desktop" })).status).toBe(202);
      await until(async () => existsSync(`${acpDump}.mcp.${first.id}.json`) && (await botById(first.id))?.busy, "the first shared desktop turn");
      const firstMount = mounted(acpDump, first.id);
      expect((await api("POST", `/api/bots/${second.id}/messages`, { text: "Use the same shared research desktop" })).status).toBe(202);
      await until(async () => existsSync(`${askerDump}.mcp.${second.id}.json`) && (await botById(second.id))?.busy, "the second shared desktop turn");
      const secondMount = mounted(askerDump, second.id);
      expect(firstMount.env).not.toEqual(secondMount.env);
      expect((await askMountedComputer(firstMount, "tools/call", LOOK)).result.content[0].text).toContain("production-vps");
      expect((await askMountedComputer(secondMount, "tools/call", LOOK)).result).toMatchObject({ isError: true, content: [{ text: CONTROL_BUSY }] });
      expect((await api("PATCH", `/api/team-computers/${teamId}`, { section: null, acknowledgeSharedAccess: true })).status).toBe(409);
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } })).status).toBe(409);

      const lease = "fixture-private-shared-lease";
      const take = await api("POST", `/api/bots/${first.id}/computer/control`, { action: "take", controlLeaseId: lease });
      expect(take.status).toBe(200);
      expect(JSON.stringify(take.body)).not.toContain(lease);
      expect((await api("GET", `/api/bots/${second.id}/computer/control`)).body.held).toBe(true);
      const wrong = await api("POST", `/api/team-computers/${teamId}/control`, { action: "release", controlLeaseId: "fixture-other-shared-lease" });
      expect(wrong.body).toMatchObject({ held: true, released: false });
      expect((await api("POST", `/api/team-computers/${teamId}/control`, { action: "release", controlLeaseId: lease })).body.released).toBe(true);
      const offset = readFileSync(dockerLog, "utf8").length;
      expect((await api("POST", `/api/bots/${first.id}/computer/screenshot`, {})).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(readFileSync(dockerLog, "utf8").slice(offset)).not.toMatch(/ssh:\/\/production-vps (?:stop|rm|kill|pause) /);
    } finally {
      writeFileSync(gateFile, "open");
      writeFileSync(askerGate, "open");
      await api("POST", `/api/bots/${first.id}/interrupt`, {});
      await api("POST", `/api/bots/${second.id}/interrupt`, {});
      await until(async () => !(await botById(first.id))?.busy && !(await botById(second.id))?.busy, "shared turn cleanup");
      await api("POST", `/api/team-computers/${teamId}/control`, { action: "release" });
      await api("PATCH", `/api/team-computers/${teamId}`, { section: null, acknowledgeSharedAccess: true });
      await api("PUT", "/api/config", { vps: { independentScreens: true } });
    }
  }, hostTimeout(45_000));

  it.each(["missing", "stopped-and-cancelled"])("cleans up shared VPS setup when its computer is %s", async (state) => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot", autoStart: false } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    const teamId = randomUUID();
    const section = `Recovery ${teamId.slice(0, 8)}`;
    const fixtureDir = dirname(dockerLog);
    const template = join(fixtureDir, "container.json.tpl");
    const original = readFileSync(template, "utf8");
    const missing = join(fixtureDir, "container-missing");
    const hold = join(fixtureDir, "hold");
    const inventoryEmpty = join(fixtureDir, "inventory-empty");
    try {
      await api("PATCH", `/api/bots/${bot.id}`, { computer: null, modelSelection: { instanceId: "vps", model: "fake-model" } });
      await api("POST", "/api/sidebar-sections", { name: section, botIds: [bot.id] });
      expect((await api("POST", "/api/team-computers", { name: "Recovery desktop", requestId: teamId, acknowledgeCost: true })).status).toBe(201);
      expect((await api("PATCH", `/api/team-computers/${teamId}`, { section, acknowledgeSharedAccess: true })).status).toBe(200);
      if (state === "missing") writeFileSync(missing, "missing");
      else writeFileSync(template, original.replace('"Running":true', '"Running":false'));
      expect((await api("POST", `/api/team-computers/${teamId}/sleep`, {})).status).toBe(409);
      writeFileSync(gateFile, "open");
      if (state === "stopped-and-cancelled") {
        writeFileSync(hold, "hold");
        rmSync(join(fixtureDir, "started"), { force: true });
      }
      const offset = readFileSync(dockerLog, "utf8").length;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Check the shared recovery desktop" })).status).toBe(202);
      if (state === "stopped-and-cancelled") {
        await until(async () => existsSync(join(fixtureDir, "started")), "shared readiness held before wake");
        expect((await api("POST", `/api/bots/${bot.id}/interrupt`, {})).status).toBe(200);
        rmSync(hold, { force: true });
      }
      await until(async () => !(await botById(bot.id))?.busy, "the failed or cancelled shared setup settling");
      expect(readFileSync(dockerLog, "utf8").slice(offset)).not.toMatch(/ssh:\/\/production-vps (?:start|run) /);
      writeFileSync(inventoryEmpty, "empty");
      const changed = await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    } finally {
      rmSync(hold, { force: true });
      writeFileSync(gateFile, "open");
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await until(async () => !(await botById(bot.id))?.busy, "recovery turn cleanup");
      await api("PATCH", `/api/team-computers/${teamId}`, { section: null, acknowledgeSharedAccess: true });
      rmSync(missing, { force: true });
      rmSync(inventoryEmpty, { force: true });
      writeFileSync(template, original);
      await api("PUT", "/api/config", { vps: { autoStart: true } });
    }
  }, hostTimeout(30_000));

  it("runs nothing of a cloud routine once its bot may not use its cloud computer, and says why", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "vps", model: "fake-model" } });
    const { body: { routine: { id } } } = await api("POST", "/api/routines", {
      botId: bot.id, name: "Night check", prompt: "Check the VPS desktop.", enabled: false, runOn: "cloud",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "off" })).status).toBe(200);
    const offset = readFileSync(dockerLog, "utf8").length;
    const { body: { run } } = await api("POST", `/api/routines/${id}/run`);
    let ended: any;
    await until(async () => { ended = (await api("GET", "/api/routines")).body.runs.find((one: any) => one.id === run.id); return ["completed", "failed"].includes(ended?.status); }, "the routine of a bot that is Off");
    expect(ended).toMatchObject({ status: "failed", error: expect.stringContaining("setting doesn't allow its cloud computer") });
    expect(readFileSync(dockerLog, "utf8").slice(offset)).not.toMatch(/ssh:\/\/production-vps (?:start|run|exec) /);
  }, hostTimeout(30_000));

  it("runs an explicitly cloud-targeted routine on the user's VPS without a provider account", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const bot = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "vps", model: "fake-model" } });
    rmSync(gateFile, { force: true });
    rmSync(`${acpDump}.mcp.${bot.id}.json`, { force: true });
    const offset = readFileSync(dockerLog, "utf8").length;
    const created = await api("POST", "/api/routines", {
      botId: bot.id, name: "Explicit VPS check", prompt: "Check the VPS desktop.", enabled: false, runOn: "cloud",
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const started = await api("POST", `/api/routines/${created.body.routine.id}/run`);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    await callTurnComputer(bot.id);
    writeFileSync(gateFile, "open");
    expect(driverSessions(readFileSync(dockerLog, "utf8").slice(offset))).toMatch(/ssh:\/\/production-vps /);
    let completed: any;
    await until(async () => {
      completed = (await api("GET", "/api/routines")).body.runs.find((run: any) => run.id === started.body.run.id);
      return completed && ["completed", "failed"].includes(completed.status);
    }, "the explicitly cloud-targeted VPS routine");
    expect(completed.status, JSON.stringify(completed)).toBe("completed");
  }, hostTimeout(30_000));

  it(
    "mounts the VPS computer on the turn, tells the model, reuses without provisioning, and clears the claim",
    async () => {
      writeFileSync(dockerLog, "");
      rmSync(gateFile, { force: true });
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);

      const bot = (await api("POST", "/api/bots")).body.bot;
      writeFileSync(join(dirname(dockerLog), "container.name"), vpsContainerName(bot.id));
      await api("PATCH", `/api/bots/${bot.id}`, {
        name: "Remote hand",
        modelSelection: { instanceId: "vps", model: "fake-model" },
      });
      expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" })).status).toBe(200);

      const fixtureDir = dirname(dockerLog);
      writeFileSync(join(fixtureDir, "hold"), "hold");
      rmSync(join(fixtureDir, "started"), { force: true });
      const provisioning = api("POST", `/api/bots/${bot.id}/computer/provision`, {});
      await until(async () => {
        try {
          readFileSync(join(fixtureDir, "started"));
          return true;
        } catch {
          return false;
        }
      }, "the held VPS lifecycle call");
      const lifecycleRace = await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } });
      expect(lifecycleRace.status).toBe(409);
      expect(lifecycleRace.body.error).toMatch(/cloud computer actions|VPS computer actions/i);
      rmSync(join(fixtureDir, "hold"), { force: true });
      expect((await provisioning).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: null })).status).toBe(200);

      const sent = await api("POST", `/api/bots/${bot.id}/messages`, { text: "check the remote desktop" });
      expect(sent.status).toBe(202);
      await until(async () => (await botById(bot.id))?.busy === true, "the gated turn");
      await callTurnComputer(bot.id);

      const aliasChange = await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } });
      expect(aliasChange.status).toBe(409);
      expect(aliasChange.body.error).toMatch(/active VPS turn/);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "box" })).status).toBe(409);

      writeFileSync(gateFile, "open");
      let snapshot: any;
      await until(async () => {
        snapshot = await botById(bot.id);
        return (
          snapshot?.busy === false &&
          snapshot.messages.some((m: any) => m.kind === "text" && m.text?.startsWith("echo: "))
        );
      }, "the echoed turn");

      const echo = snapshot.messages.find((m: any) => m.kind === "text" && m.text?.startsWith("echo: ")).text;
      expect(echo).toContain("a sandboxed computer on the person's own VPS");
      expect(echo).toContain("vm_exec runs a shell command on this desktop");
      expect(echo).toContain("/home/cua/workspace");
      expect(echo).toContain("persistent volume");

      const calls = readFileSync(dockerLog, "utf8");
      expect(driverSessions(calls)).toMatch(new RegExp(`ssh://production-vps .*${CONTAINER_ID}`));

      // The Local VM boot probe also hits the fake docker, without -H.
      const invocations = calls
        .split("\n")
        .filter((line) => line.startsWith("-H ssh://"));
      expect(invocations.length).toBeGreaterThan(0);
      for (const line of invocations) {
        const command = line.split(" ")[2];
        expect(["image", "inspect", "exec", "version"], line).toContain(command);
      }

      const status = await api("GET", `/api/bots/${bot.id}/computer`);
      expect(status.status).toBe(200);
      expect(status.body).toMatchObject({ backend: "vps", ready: true, container: "running" });

      const explicitThread = (await api("POST", `/api/bots/${bot.id}/tasks`, {})).body.task.threadId;
      rmSync(`${acpDump}.mcp.${bot.id}.json`, { force: true });
      rmSync(gateFile, { force: true });
      writeFileSync(dockerLog, "");
      const cloudTurn = await api("POST", `/api/bots/${bot.id}/messages`, { threadId: explicitThread, text: "Open Chrome on the VPS and inspect the page" });
      expect(cloudTurn.status, JSON.stringify(cloudTurn.body)).toBe(202);
      await callTurnComputer(bot.id);
      writeFileSync(gateFile, "open");
      expect(driverSessions(readFileSync(dockerLog, "utf8"))).toMatch(/ssh:\/\/production-vps /);
      await until(async () => {
        const task = (await botById(bot.id))?.tasks?.find((entry: any) => entry.threadId === explicitThread);
        const replies = (await api("GET", `/api/threads/${explicitThread}/messages`)).body.messages as any[];
        return !task?.busy && replies.some((message) => message.text?.startsWith("echo: "));
      }, "the explicit VPS turn");
      const threadPreview = await api("GET", `/api/bots/${bot.id}/computer?threadId=${explicitThread}`);
      expect(threadPreview.body).toMatchObject({ surface: "cloud", backend: "vps", ready: true });

      const created = await api("POST", "/api/routines", {
        botId: bot.id, name: "VPS scheduled check", prompt: "Check the existing VPS.", enabled: false,
        schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      expect(created.body.routine.runOn).toBe("here");
      const started = await api("POST", `/api/routines/${created.body.routine.id}/run`);
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      let completed: any;
      await until(async () => {
        completed = (await api("GET", "/api/routines")).body.runs.find((run: any) => run.id === started.body.run.id);
        return completed?.status === "completed";
      }, "the routine on the existing VPS");
      const routineMessages = (await api("GET", `/api/threads/${completed.threadId}/messages?limit=100`)).body.messages;
      expect(routineMessages.some((message: any) => message.text?.includes("a sandboxed computer on the person's own VPS"))).toBe(true);

      // a run reads completed a beat before its turn lets the VPS go; this checks the guard for the computers left behind
      await until(async () => !(await botById(bot.id))?.busy, "the routine's turn to let the VPS go");
      const released = await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } });
      expect(released.status, JSON.stringify(released.body)).toBe(409);
      expect(released.body.error).toMatch(/remove.*VPS computers/i);

      writeFileSync(join(fixtureDir, "inventory-empty"), "empty");
      writeFileSync(join(fixtureDir, "hold"), "hold");
      rmSync(join(fixtureDir, "started"), { force: true });
      const changing = api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } });
      await until(async () => {
        try {
          readFileSync(join(fixtureDir, "started"));
          return true;
        } catch {
          return false;
        }
      }, "the held VPS alias validation");
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "do not cross hosts" })).status).toBe(409);
      expect((await api("POST", `/api/bots/${bot.id}/computer/provision`, {})).status).toBe(409);
      expect((await api("DELETE", `/api/bots/${bot.id}`)).status).toBe(409);
      rmSync(join(fixtureDir, "hold"), { force: true });
      expect((await changing).status).toBe(200);
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    },
    60_000,
  );

  it(
    "runs two turns of one bot on the VPS at once; the desktop is claimed by the first computer call and waited for by name",
    async () => {
      writeFileSync(dockerLog, "");
      rmSync(gateFile, { force: true });
      rmSync(`${acpDump}.mcp.json`, { force: true });
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
      const bot = (await api("POST", "/api/bots")).body.bot;
      writeFileSync(join(dirname(dockerLog), "container.name"), vpsContainerName(bot.id));
      await api("PATCH", `/api/bots/${bot.id}`, { name: "TCPR operator", modelSelection: { instanceId: "vps", model: "fake-model" } });
      expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" })).status).toBe(200);
      const mountedComputer = async () => {
        const computer = await turnComputer(bot.id);
        expect(computer, "no computer MCP server reached the agent").toBeTruthy();
        return computer!;
      };
      const callScreen = (mount: Awaited<ReturnType<typeof mountedComputer>>) =>
        askMountedComputer(mount, "tools/call", LOOK);
      const activities = async (threadId: string) =>
        ((await api("GET", `/api/threads/${threadId}/messages`)).body.messages as any[])
          .filter((m) => m.kind === "activity").map((m) => String(m.tool?.name ?? ""));
      const taskBusy = async (threadId: string) => Boolean((await botById(bot.id))?.tasks?.find((t: any) => t.threadId === threadId)?.busy);

      const refill = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "TCPR 3 hour capacity refill" })).body.task;
      const check = (await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Queue check" })).body.task;
      try {
        expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId: refill.threadId, text: "Refill capacity on the VPS" })).status).toBe(202);
        await until(async () => existsSync(`${acpDump}.mcp.${bot.id}.json`) && await taskBusy(refill.threadId), "the long VPS turn");
        const refillMount = await mountedComputer();
        rmSync(`${acpDump}.mcp.${bot.id}.json`, { force: true });

        expect((await api("POST", `/api/bots/${bot.id}/messages`, { threadId: check.threadId, text: "Check the queue on the VPS" })).status).toBe(202);
        await until(async () => existsSync(`${acpDump}.mcp.${bot.id}.json`) && await taskBusy(check.threadId), "the second VPS turn, while the first still runs");
        const checkMount = await mountedComputer();
        expect(checkMount.env).not.toEqual(refillMount.env);
        expect(await taskBusy(refill.threadId)).toBe(true);
        expect((await activities(check.threadId)).join("|")).not.toContain("Waiting for its turn");
        expect((await activities(refill.threadId)).join("|")).not.toContain("Waiting for its turn");

        expect(JSON.stringify(await callScreen(checkMount))).not.toContain(CONTROL_BUSY);
        expect((await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } })).status).toBe(409);
        const started = Date.now();
        const contended = await callScreen(refillMount);
        expect(contended.result).toMatchObject({ isError: true, content: [{ type: "text", text: CONTROL_BUSY }] });
        expect(Date.now() - started).toBeGreaterThanOrEqual(CALL_WAIT_MS - 200);
        // The chip may add a queue position and an estimate; the holder it names is what is under test.
        const waitChip = /^Waiting for its turn on this computer(?:, \d+(?:st|nd|rd|th) in queue)?: TCPR operator is running Queue check\. Starts automatically when that finishes(?:; recent waits here have taken [^.]+)?\.$/;
        await until(async () => (await activities(refill.threadId)).some((name) => waitChip.test(name)), "the wait chip naming the holder");

        writeFileSync(gateFile, "open");
        await until(async () => (await botById(bot.id))?.busy === false, "both turns settling");
        await until(async () => (await activities(refill.threadId)).some((name) =>
          name.startsWith("Computer free: continuing after ") || name.startsWith("Stopped waiting for the computer after ")), "the wait chip saying how the wait ended");
        const settled = await activities(refill.threadId);
        expect(settled.join("|")).not.toMatch(/still busy|error/i);
        expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
      } finally {
        writeFileSync(gateFile, "open");
        await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: refill.threadId });
        await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: check.threadId });
      }
    },
    60_000,
  );

  it("runs a teammate turn whose Auto VPS is unavailable, and its first computer call says why instead of failing the turn", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const asker = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${asker.id}`, { name: "Asker", browser: false, autoStartVps: false, modelSelection: { instanceId: "asker", model: "fake-model" } });
    const teammate = (await api("POST", "/api/bots")).body.bot;
    await api("PATCH", `/api/bots/${teammate.id}`, { name: "VPS teammate", browser: false, cloudBackend: "vps", computer: null, autoStartVps: false,
      modelSelection: { instanceId: "vps", model: "fake-model" } });
    writeFileSync(join(dirname(dockerLog), "container.name"), vpsContainerName(teammate.id));
    const template = join(dirname(dockerLog), "container.json.tpl");
    const original = readFileSync(template, "utf8");
    writeFileSync(template, original.replace('"Running":true', '"Running":false'));
    rmSync(gateFile, { force: true });
    rmSync(askerGate, { force: true });
    rmSync(`${askerDump}.mcp.${asker.id}.json`, { force: true });
    rmSync(`${acpDump}.mcp.${teammate.id}.json`, { force: true });
    try {
      expect((await api("POST", `/api/bots/${asker.id}/messages`, { text: "Ask your teammate for the queue summary" })).status).toBe(202);
      await until(async () => existsSync(`${askerDump}.mcp.${asker.id}.json`), "the asker's turn");
      const agents = (JSON.parse(readFileSync(`${askerDump}.mcp.${asker.id}.json`, "utf8")) as Array<{ name: string; env?: Array<{ name: string; value: string }> }>)
        .find((server) => server.name === "agents");
      const token = agents?.env?.find((entry) => entry.name === "TAKO_COMMS_TOKEN")?.value ?? "";
      const sent = await fetch(`${BASE}/api/internal/coordinate-bots`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ botIds: [teammate.id], title: "Queue summary", message: "Summarise the queue numbers from this morning." }),
      });
      expect(sent.status, await sent.text()).toBe(200);
      const workThread = (await botById(teammate.id)).tasks.find((task: { title: string }) => task.title === "@Asker").threadId;
      const refused = JSON.stringify(await callTurnComputer(teammate.id));
      expect(refused).toContain("The Tako VPS container is stopped");
      expect(refused).toContain("set where this bot works to Cloud desktop");
      expect(refused).not.toMatch(/start VPS automatically/i);
      writeFileSync(gateFile, "open");
      const replies = async () => ((await api("GET", `/api/threads/${workThread}/messages?limit=100`)).body.messages as any[]) ?? [];
      await until(async () => (await replies()).some((message) =>
        message.text?.startsWith("echo: ") || String(message.tool?.name ?? "").startsWith("error:")), "the teammate's turn");
      expect((await replies()).filter((message) => String(message.tool?.name ?? "").startsWith("error:"))).toEqual([]);
    } finally {
      writeFileSync(gateFile, "open");
      writeFileSync(template, original);
      writeFileSync(askerGate, "open");
      await api("POST", `/api/bots/${asker.id}/interrupt`, {});
    }
  }, hostTimeout(45_000));

  it(
    "keeps each bot on its own SSH alias: per-bot routing, a merged inventory, and the move guards",
    async () => {
      writeFileSync(dockerLog, "");
      rmSync(join(dirname(dockerLog), "inventory-empty"), { force: true });
      writeFileSync(gateFile, "open");
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
      const alpha = (await api("POST", "/api/bots")).body.bot;
      const beta = (await api("POST", "/api/bots")).body.bot;
      const free = (await api("POST", "/api/bots")).body.bot;
      const alphaName = vpsContainerName(alpha.id);
      const betaName = vpsContainerName(beta.id);
      writeFileSync(join(dirname(dockerLog), "container.name.alpha-vps"), alphaName);
      writeFileSync(join(dirname(dockerLog), "container.name.production-vps"), betaName);

      expect((await api("PATCH", `/api/bots/${alpha.id}`, { cloudBackend: "vps" })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${alpha.id}`, { vpsAlias: "alpha-vps" })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${beta.id}`, { cloudBackend: "vps" })).status).toBe(200);
      expect((await botById(alpha.id)).vpsAlias).toBe("alpha-vps");
      expect((await botById(beta.id)).vpsAlias).toBeUndefined();

      // Each bot's status inspects the server it was pointed at.
      const alphaStatus = await api("GET", `/api/bots/${alpha.id}/computer`);
      expect(alphaStatus.status, JSON.stringify(alphaStatus.body)).toBe(200);
      expect(alphaStatus.body).toMatchObject({ backend: "vps", ready: true });
      const betaStatus = await api("GET", `/api/bots/${beta.id}/computer`);
      expect(betaStatus.status, JSON.stringify(betaStatus.body)).toBe(200);
      expect(betaStatus.body).toMatchObject({ backend: "vps", ready: true });
      const log = readFileSync(dockerLog, "utf8");
      expect(log).toMatch(/-H ssh:\/\/alpha-vps (?:container )?inspect /);
      expect(log).toMatch(/-H ssh:\/\/production-vps (?:container )?inspect /);

      // The preview and the panel's own actions go to the bot's server and never touch the default.
      const hosts = () => [...readFileSync(dockerLog, "utf8").matchAll(/-H ssh:\/\/([\w.-]+)/g)].map((match) => match[1]);
      writeFileSync(dockerLog, "");
      expect((await api("POST", `/api/bots/${alpha.id}/computer/screenshot`, {})).status).toBe(200);
      expect((await api("POST", `/api/bots/${alpha.id}/computer/provision`, {})).status).toBe(200);
      expect(hosts().length).toBeGreaterThan(0);
      expect(new Set(hosts())).toEqual(new Set(["alpha-vps"]));

      // The Settings inventory spans both servers and tags every computer with its alias.
      const inventory = await api("GET", "/api/computers/vps");
      expect(inventory.status, JSON.stringify(inventory.body)).toBe(200);
      expect(inventory.body.vpsAliases).toEqual(["production-vps", "alpha-vps"]);
      const alphaRow = (inventory.body.instances as any[]).find((row) => row.ownerBotId === alpha.id);
      const betaRow = (inventory.body.instances as any[]).find((row) => row.ownerBotId === beta.id);
      expect(alphaRow).toMatchObject({ vpsAlias: "alpha-vps", name: alphaName, state: "running" });
      expect(betaRow).toMatchObject({ vpsAlias: "production-vps", name: betaName, state: "running" });

      // The default server stays attached while a computer still lives on it.
      expect((await api("PUT", "/api/config", { vps: { sshAlias: "other-vps" } })).status).toBe(409);

      // A live computer blocks its owner's move, even to clear the override.
      const blocked = await api("PATCH", `/api/bots/${alpha.id}`, { vpsAlias: "gamma-vps" });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error).toMatch(/remove this bot's VPS computer/i);
      expect((await api("PATCH", `/api/bots/${alpha.id}`, { vpsAlias: null })).status).toBe(409);
      expect((await botById(alpha.id)).vpsAlias).toBe("alpha-vps");

      // A bot with no computer of its own chooses a server freely, then falls back to the default.
      expect((await api("PATCH", `/api/bots/${free.id}`, { vpsAlias: "gamma-vps" })).status).toBe(200);
      expect((await botById(free.id)).vpsAlias).toBe("gamma-vps");
      expect((await api("PATCH", `/api/bots/${free.id}`, { vpsAlias: null })).status).toBe(200);
      expect((await botById(free.id)).vpsAlias).toBeUndefined();
      expect((await api("PATCH", `/api/bots/${free.id}`, { vpsAlias: "bad alias!" })).status).toBe(400);

      // A real turn mounts the computer bridge against the bot's own server.
      expect((await api("PATCH", `/api/bots/${alpha.id}`, { browser: false, modelSelection: { instanceId: "vps", model: "fake-model" } })).status).toBe(200);
      rmSync(`${acpDump}.mcp.${alpha.id}.json`, { force: true });
      rmSync(gateFile, { force: true });
      writeFileSync(dockerLog, "");
      try {
        expect((await api("POST", `/api/bots/${alpha.id}/messages`, { text: "Check the desk on my own server" })).status).toBe(202);
        await callTurnComputer(alpha.id);
        const sessions = driverSessions(readFileSync(dockerLog, "utf8"));
        expect(sessions).toMatch(/ssh:\/\/alpha-vps /);
        expect(sessions).not.toContain("production-vps");
      } finally {
        writeFileSync(gateFile, "open");
        await api("POST", `/api/bots/${alpha.id}/interrupt`, {});
      }

      // Deleting the bot checks and removes its computer on its own server only.
      await until(async () => (await botById(alpha.id))?.busy === false, "the alpha turn to settle");
      writeFileSync(dockerLog, "");
      const deleted = await api("DELETE", `/api/bots/${alpha.id}`);
      expect(deleted.status, JSON.stringify(deleted.body)).toBeLessThan(300);
      const deletion = readFileSync(dockerLog, "utf8");
      expect(deletion).toMatch(/-H ssh:\/\/alpha-vps rm -f /);
      expect(deletion).not.toContain("ssh://production-vps");
    },
    60_000,
  );

  it("never keeps a bot on a server that is gone: it moves off, switches computer and is deleted", async () => {
    expect((await api("PUT", "/api/config", { vps: { sshAlias: "production-vps", mode: "per-bot" } })).status).toBe(200);
    const leaving = (await api("POST", "/api/bots")).body.bot;
    const switching = (await api("POST", "/api/bots")).body.bot;
    for (const bot of [leaving, switching]) {
      expect((await api("PATCH", `/api/bots/${bot.id}`, { cloudBackend: "vps" })).status).toBe(200);
      expect((await api("PATCH", `/api/bots/${bot.id}`, { vpsAlias: "gone-vps" })).status).toBe(200);
    }
    // The provider cancelled the server, or the alias left ~/.ssh/config: nothing answers for gone-vps any more.
    const gone = join(dirname(dockerLog), "unreachable.gone-vps");
    writeFileSync(gone, "");
    try {
      const moved = await api("PATCH", `/api/bots/${leaving.id}`, { vpsAlias: null });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      expect(moved.body.bot.vpsAlias).toBeUndefined();
      expect(moved.body.notice).toContain("gone-vps could not be reached");
      expect(moved.body.notice).toContain(`ssh gone-vps docker rm -f ${vpsContainerName(leaving.id)}`);

      expect((await api("PATCH", `/api/bots/${switching.id}`, { cloudBackend: "box" })).status).toBe(200);
      const deleted = await api("DELETE", `/api/bots/${switching.id}`);
      expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
      expect(deleted.body.notice).toContain("gone-vps could not be reached");
      expect(deleted.body.notice).toContain(vpsContainerName(switching.id));
      expect(await botById(switching.id)).toBeUndefined();
    } finally {
      rmSync(gone, { force: true });
      await api("DELETE", `/api/bots/${leaving.id}`);
    }
  }, hostTimeout(30_000));
});
