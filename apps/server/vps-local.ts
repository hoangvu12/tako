// A server that "Add your VPS" installed runs on the VPS itself: its bots' VPS computers live on this machine's own
// Docker (the install gave the service user the docker group, gVisor and the host fence), with no SSH in between.
import { LEGACY } from "../desktop/legacy-names.mjs";
import { independentScreenExecArgs, isManagedScreenViewerPort, type IndependentScreenTarget } from "./shared-desktop-screens.ts";
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createConnection, createServer, type AddressInfo, type Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

/** The VPS alias that means this server's own Docker; only on a linked VPS, anywhere else it is an ordinary SSH alias. */
export const THIS_SERVER_VPS = "this-server";

const RECHECK_MS = 10_000;
let known: { at: number; value: boolean } | null = null;

/** DUSK_VPS_DOCKER=local forces it on, =ssh off; otherwise the link agent's tunnel file on Linux says so. */
export function detectThisServerVps(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = env.HOME || homedir(),
): boolean {
  if (env.DUSK_VPS_DOCKER === "local") return true;
  if (env.DUSK_VPS_DOCKER === "ssh" || platform !== "linux") return false;
  return ["duskbot-link", LEGACY.linkConfigDir].some((dir) => existsSync(join(home, ".config", dir, "tunnel.json")));
}

/** Rechecked every few seconds: the link step writes the tunnel file after the server first starts. */
export function vpsIsThisServer(now = Date.now()): boolean {
  const forced = process.env.DUSK_VPS_DOCKER;
  if (forced === "local" || forced === "ssh") return forced === "local";
  if (!known || now - known.at >= RECHECK_MS) known = { at: now, value: detectThisServerVps() };
  return known.value;
}

export function isThisServerVps(alias: string | null | undefined): boolean {
  return alias === THIS_SERVER_VPS && vpsIsThisServer();
}

/** One loopback port that reaches a container's noVNC: an SSH forward to a remote VPS, or a socket pipe on this one. */
export interface ViewerLink {
  port: number;
  alive(): boolean;
  stop(): void;
}

/** This server's own Docker: the container's private bridge address is a hop away, so no SSH, just a pipe. */
export async function forwardViewer(
  privateIp: string,
  dial: (() => Socket) | undefined = undefined,
  remotePort = 6901,
): Promise<ViewerLink> {
  if (!/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)\d{1,3}\.\d{1,3}(\.\d{1,3})?$/.test(privateIp)) throw new Error("invalid VPS private container address");
  if (!isManagedScreenViewerPort(remotePort)) throw new Error("invalid VPS viewer port");
  const connect = dial ?? (() => createConnection({ host: privateIp, port: remotePort }));
  const sockets = new Set<Socket>();
  let open = true;
  const server = createServer((client) => {
    const upstream = connect();
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.setNoDelay(true);
      socket.once("error", () => socket.destroy());
      socket.once("close", () => { sockets.delete(socket); client.destroy(); upstream.destroy(); });
    }
    client.pipe(upstream).pipe(client);
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    // SAFETY: bound to an IPv4 TCP address, so Node returns AddressInfo, not a socket path.
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
  return {
    port,
    alive: () => open,
    stop: () => {
      if (!open) return;
      open = false;
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

// The bot's browser is the Chromium on its own desktop, so the person watches it on the Screen and takes control of the
// same window. Its DevTools port stays on the box's loopback (Chromium binds nothing else); each connection runs this as
// uid 1000 inside the box over `docker exec`, which also reopens Chromium when someone closed it. No port is published.
const BOX_CHROME_RELAY = `import os, socket, subprocess, sys, threading, time
def dial():
    try:
        return socket.create_connection(("127.0.0.1", 9222), 2)
    except OSError:
        return None
s = dial()
if s is None:
    try:
        subprocess.run(["/usr/local/bin/omb-screen", "primary-browser-ensure"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20, check=True)
    except (OSError, subprocess.SubprocessError):
        sys.exit(4)
    for _ in range(150):
        time.sleep(0.1)
        s = dial()
        if s is not None:
            break
if s is None:
    sys.exit(3)
s.settimeout(None)
def up():
    while True:
        data = os.read(0, 65536)
        if not data:
            break
        s.sendall(data)
    try:
        s.shutdown(socket.SHUT_WR)
    except OSError:
        pass
threading.Thread(target=up, daemon=True).start()
out = sys.stdout.buffer
while True:
    data = s.recv(65536)
    if not data:
        break
    out.write(data)
    out.flush()
`;
export function boxChromeExecArgs(container: string, screen?: IndependentScreenTarget): string[] {
  if (!/^[a-z0-9][a-z0-9_.-]{0,127}$/i.test(container)) throw new Error("invalid container");
  if (screen) {
    const args = independentScreenExecArgs(container, "ensure", screen);
    return ["exec", "-i", "-u", "cua", container, "/usr/local/bin/omb-screen", "relay", ...args.slice(-3)];
  }
  return ["exec", "-i", "-u", "1000:1000", container, "python3", "-I", "-c", BOX_CHROME_RELAY];
}

/** agent-browser 0.45.1 looks for the files of an upload on this machine when its browser's address is a loopback one, and
 * leaves them to the browser at any other. This is a relay's address in a form it doesn't count as loopback; Windows
 * can't connect to 0.0.0.0. */
export function relayAddressForAgentBrowser(url: string): string {
  return url.replace("127.0.0.1", process.platform === "win32" ? "localhost." : "0.0.0.0");
}

/** A loopback CDP address for the Chromium inside one box: every connection is piped through its own `docker exec`. */
export async function boxChromeRelay(spawnRelay: () => ChildProcess, failed?: () => void): Promise<{ url: string; close: () => void }> {
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    sockets.add(client);
    client.setNoDelay(true);
    const child = spawnRelay();
    let endedFirst: "client" | "relay" | undefined;
    const drop = () => { client.destroy(); if (child.exitCode === null && !child.killed) child.kill("SIGTERM"); };
    client.once("error", drop);
    client.once("close", () => { endedFirst ??= "client"; sockets.delete(client); drop(); });
    child.once("error", () => { failed?.(); drop(); });
    child.once("close", code => { if (code && endedFirst !== "client") failed?.(); drop(); });
    child.stdin?.on("error", () => { endedFirst ??= "relay"; drop(); });
    child.stdout?.once("end", () => { endedFirst ??= "relay"; });
    if (!child.stdin || !child.stdout) return drop();
    client.pipe(child.stdin);
    child.stdout.pipe(client);
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    // SAFETY: bound to an IPv4 TCP address, so Node returns AddressInfo, not a socket path.
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
  server.unref();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => { server.close(); for (const socket of sockets) socket.destroy(); },
  };
}
