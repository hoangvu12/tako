import { independentScreenTarget } from "./shared-desktop-screens.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createConnection, createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { vpsSshAlias } from "./config.ts";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";

import { vpsDockerArgs } from "./vps-computer.ts";
import { THIS_SERVER_VPS, boxChromeExecArgs, boxChromeRelay, detectThisServerVps, forwardViewer, relayAddressForAgentBrowser } from "./vps-local.ts";

afterEach(() => { vi.unstubAllEnvs(); });

describe("a server on its own linked VPS", () => {
  it("knows it is one from the link agent's tunnel file, on Linux only, and the env can say either way", () => {
    const home = mkdtempSync(join(tmpdir(), "tako-vps-local-"));
    try {
      expect(detectThisServerVps({}, "linux", home)).toBe(false);
      mkdirSync(join(home, ".config", "tako-link"), { recursive: true });
      writeFileSync(join(home, ".config", "tako-link", "tunnel.json"), "{}");
      expect(detectThisServerVps({}, "linux", home)).toBe(true);
      expect(detectThisServerVps({}, "darwin", home)).toBe(false);
      expect(detectThisServerVps({ TAKO_VPS_DOCKER: "ssh" }, "linux", home)).toBe(false);
      expect(detectThisServerVps({ TAKO_VPS_DOCKER: "local" }, "darwin", home)).toBe(true);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("drives its own Docker with no SSH, while a saved alias still goes over SSH", () => {
    vi.stubEnv("TAKO_VPS_DOCKER", "local");
    expect(vpsSshAlias({})).toBe(THIS_SERVER_VPS);
    expect(vpsSshAlias({ vps: { sshAlias: "production-vps" } })).toBe("production-vps");
    expect(vpsDockerArgs(THIS_SERVER_VPS, ["ps"])).toEqual(["ps"]);
    expect(vpsDockerArgs("production-vps", ["ps"])).toEqual(["-H", "ssh://production-vps", "ps"]);
    vi.stubEnv("TAKO_VPS_DOCKER", "ssh");
    expect(vpsSshAlias({})).toBeNull();
  });

  it("pipes one loopback port to a container's private address, and stops every socket when closed", async () => {
    await expect(forwardViewer("127.0.0.1")).rejects.toThrow(/private container address/);
    await expect(forwardViewer("8.8.8.8")).rejects.toThrow(/private container address/);
    for (const port of [6900, 6922, 6921.5]) await expect(forwardViewer("172.18.0.2", undefined, port)).rejects.toThrow(/port/);
    const echo = createServer((socket) => socket.pipe(socket));
    await new Promise<void>((resolve) => echo.listen(0, "127.0.0.1", resolve));
    const echoPort = (echo.address() as AddressInfo).port;
    const link = await forwardViewer("172.18.0.2", () => createConnection({ host: "127.0.0.1", port: echoPort }), 6921);
    const client = createConnection({ host: "127.0.0.1", port: link.port });
    const got = await new Promise<string>((resolve) => { client.once("data", (data) => resolve(data.toString())); client.write("RFB 003.008\n"); });
    expect(got).toBe("RFB 003.008\n");
    expect(link.alive()).toBe(true);
    const closed = new Promise((resolve) => client.once("close", resolve));
    link.stop();
    await closed;
    expect(link.alive()).toBe(false);
    await new Promise((resolve) => echo.close(resolve));
  });

  it("reaches the box's own Chromium through docker exec as the desktop user, never a published port", async () => {
    const id = "a".repeat(64);
    const args = boxChromeExecArgs(id);
    expect(args.slice(0, 6)).toEqual(["exec", "-i", "-u", "1000:1000", id, "python3"]);
    expect(args.at(-1)).toContain("9222");
    expect(boxChromeExecArgs("my-desktop")).toContain("my-desktop");
    expect(() => boxChromeExecArgs("bad name; echo hi")).toThrow(/invalid/);
    expect(() => boxChromeExecArgs("--privileged")).toThrow(/invalid/);
    const relay = await boxChromeRelay(() => spawn("cat", [], { stdio: ["pipe", "pipe", "ignore"] }));
    expect(relay.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const client = createConnection({ host: "127.0.0.1", port: Number(new URL(relay.url).port) });
    const got = await new Promise<string>((resolve) => { client.once("data", (data) => resolve(data.toString())); client.write("GET /json/version HTTP/1.1\r\n\r\n"); });
    expect(got).toBe("GET /json/version HTTP/1.1\r\n\r\n");
    const closed = new Promise((resolve) => client.once("close", resolve));
    relay.close();
    await closed;
  });
});

it("is reached at an address agent-browser takes for another machine's, so it leaves an upload's paths to the box", async () => {
  const relay = await boxChromeRelay(() => spawn(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { stdio: ["pipe", "pipe", "ignore"] }));
  try {
    const { hostname, port } = new URL(relayAddressForAgentBrowser(relay.url));
    expect(hostname).not.toMatch(/^127\.|^\[::1\]$|(^|\.)localhost$/);
    const client = createConnection({ host: hostname, port: Number(port) });
    const got = await new Promise<string>((resolve, reject) => { client.once("error", reject); client.once("data", (data) => resolve(data.toString())); client.write("GET /json/version"); });
    client.destroy();
    expect(got).toBe("GET /json/version");
  } finally { relay.close(); }
});

it("uses the generation-locked guest relay for an independent browser", () => {
  const target = independentScreenTarget("screen-bot", 21);
  const id = "a".repeat(64);
  expect(boxChromeExecArgs(id, target)).toEqual(["exec", "-i", "-u", "cua", id, "/usr/local/bin/tako-screen", "relay", "21", target.botHash, target.generation]);
  expect(() => boxChromeExecArgs(id, { ...target, cdpPort: 9222 })).toThrow(/identity changed/);
});

it("reports a failed guest browser relay so readiness can be rechecked, also when its output ends before it has exited", async () => {
  const failed = vi.fn();
  const outputEndsThenFails = "process.on('SIGTERM', () => process.exit(3)); setInterval(() => {}, 1000); require('node:fs').closeSync(1)";
  const relay = await boxChromeRelay(() => spawn(process.execPath, ["-e", outputEndsThenFails], { stdio: ["pipe", "pipe", "ignore"] }), failed);
  try {
    createConnection({ host: "127.0.0.1", port: Number(new URL(relay.url).port) });
    await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce(), 10_000);
  } finally { relay.close(); }
});

it("doesn't take the end of a connection for a failure, though docker and ssh then exit with an error", async () => {
  const failed = vi.fn();
  const started: ChildProcess[] = [];
  const relay = await boxChromeRelay(() => {
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => process.exit(143)); setInterval(() => {}, 1000); process.stdin.pipe(process.stdout)"], { stdio: ["pipe", "pipe", "ignore"] });
    started.push(child);
    return child;
  }, failed);
  try {
    const client = createConnection({ host: "127.0.0.1", port: Number(new URL(relay.url).port) });
    await new Promise((resolve) => { client.once("data", resolve); client.write("GET /json/version HTTP/1.1\r\n\r\n"); });
    const ended = once(started[0]!, "close");
    client.destroy();
    await ended;
    expect(failed).not.toHaveBeenCalled();
  } finally { relay.close(); }
});

it.skipIf(process.platform === "win32").each([["at once", 1, 0], ["only on the third try, on a slow computer", 3, 0], ["never", Infinity, 4]])("reopens a closed Chromium through the screen's own controller, which starts it %s", (_when, startsOnTry, relayExit) => {
  const relay = boxChromeExecArgs("a".repeat(64)).at(-1)!;
  const setup = `import atexit, json, socket, subprocess, time
opened = []
atexit.register(lambda: print(json.dumps(opened)))
clock = [0]
time.monotonic = lambda: clock[0]
def sleep(delay): clock[0] += max(delay, 1)
time.sleep = sleep
class Connection:
    def settimeout(self, value): pass
    def sendall(self, value): pass
    def shutdown(self, value): pass
    def recv(self, count): return b""
def connect(*args):
    if len(opened) < ${startsOnTry === Infinity ? 1e9 : startsOnTry}: raise OSError("not listening")
    return Connection()
socket.create_connection = connect
def controller(args, **kwargs):
    opened.append(args)
    if len(opened) < ${startsOnTry === Infinity ? 1e9 : startsOnTry}: raise subprocess.CalledProcessError(1, args)
subprocess.run = controller
`;
  const { status, stdout } = spawnSync("python3", ["-I", "-c", setup + relay], { input: "", encoding: "utf8" });
  expect(status).toBe(relayExit);
  const asked = JSON.parse(stdout) as string[][];
  if (relayExit === 0) expect(asked).toHaveLength(startsOnTry);
  expect(new Set(asked.map(String))).toEqual(new Set(["/usr/local/bin/tako-screen,primary-browser-ensure"]));
});
