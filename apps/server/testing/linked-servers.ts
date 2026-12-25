// Real fake-engine servers that find and trust each other over the device link, with only the Tailscale CLI faked.
// Linux and Windows route all of 127.0.0.0/8 to loopback, so each server takes its own 127.0.0.x as its tailnet address.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { DevicesView } from "../../../packages/shared/device-link.ts";
import type { FakeNode } from "./fake-tailscale.ts";
import { removeTempDir } from "./cleanup.ts";
import { startLinkWire, type LinkWire } from "./link-wire.ts";
import { freePortBlock } from "./ports.ts";
import { launchRestartableServer, type RestartableServer } from "./restartable-server.ts";

export const OWNER_USER = 1001;
export const STRANGER_USER = 2002;
/** The tailnet address of a node no server runs on, whose user is not the owner. */
export const STRANGER_ADDRESS = "127.0.0.250";
/** An address the fake tailnet does not know. */
export const OFF_TAILNET_ADDRESS = "127.0.0.251";
const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fake-tailscale.ts");
const ENV_KEYS = ["TAKO_TAILSCALE_CLI", "TAKO_LINK_PORT"] as const;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const recentlyOfflineError = (name: string, after: string) =>
  new RegExp(`${escaped(name)} is offline \\(last seen \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ, (just now|\\d+ min ago)\\)${escaped(after)}`);

export interface LinkedServer extends RestartableServer {
  /** The Tailscale host name, which is also the Device's name until renamed. */
  host: string;
  address: string;
  /** The Device id other servers list it by. */
  id: string;
  stopKeepingTailscaleOnline(): Promise<void>;
  startSignedOutOfTailscale(): Promise<void>;
  unlink(): Promise<void>;
  relink(): void;
  inTailnet(present: boolean): void;
  signInToTailscale(user: number): void;
  signedOutOfTailscale(signedOut: boolean): void;
  /** Its next `times` status commands fail; the result tells how many have. */
  failTailscaleStatus(times: number): () => number;
  takeAddressOf(wire: LinkWire): void;
}

export interface LinkedServers {
  servers: LinkedServer[];
  linkPort: number;
  wires: LinkWire[];
  close(): Promise<void>;
}

export async function bytesAt(server: LinkedServer, path: string): Promise<Buffer> {
  const response = await fetch(server.url + path);
  if (response.status !== 200) throw new Error(`${path} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function devices(server: RestartableServer): Promise<DevicesView> {
  return await (await fetch(`${server.url}/api/devices`)).json() as DevicesView;
}

async function listedOnlineByRunningPeers(server: LinkedServer, peers: LinkedServer[], readyMs: number): Promise<void> {
  const deadline = Date.now() + readyMs;
  for (;;) {
    const views = await Promise.all(peers.map((peer) => devices(peer).catch(() => null)));
    if (views.every((view) => !view || view.devices.some((device) => device.id === server.id && device.online))) return;
    if (Date.now() > deadline) throw new Error(`${server.host} did not come back online for its peers: ${JSON.stringify(views)}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** One server per host name, owner's user, at 127.0.0.2, .3, …; resolves once every server lists every other online. */
export async function launchLinkedServers(hosts: string[], options: { readyMs?: number; pathFirst?: string; scripted?: boolean; env?: NodeJS.ProcessEnv; instances?: Record<string, unknown>; wires?: boolean } = {}): Promise<LinkedServers> {
  const root = mkdtempSync(join(tmpdir(), "tako-linked-"));
  const roots = hosts.map((host) => mkdtempSync(join(root, `${host.replace(/\W/g, "")}-`)));
  const addresses = hosts.map((_, index) => `127.0.0.${index + 2}`);
  const wireAddresses = hosts.map((_, index) => `127.0.0.${index + 102}`);
  const nodes: FakeNode[] = [
    ...hosts.map((host, index) => ({ ip: addresses[index]!, user: OWNER_USER, host, dataDirRoot: roots[index], ...(options.wires ? { peersReachItAt: wireAddresses[index] } : {}) })),
    { ip: STRANGER_ADDRESS, user: STRANGER_USER, host: "strangers-laptop" },
  ];
  const writeTailnet = () => writeFileSync(join(root, "tailnet.json"), JSON.stringify({ nodes }));
  writeTailnet();
  const cli = join(root, "tailscale.ts");
  copyFileSync(FAKE, cli);
  const linkPort = await freePortBlock([0]);
  const wires = options.wires ? await Promise.all(hosts.map((_, index) => startLinkWire({ listenOn: wireAddresses[index]!, server: addresses[index]!, port: linkPort }))) : [];
  const before = ENV_KEYS.map((key) => process.env[key]);
  process.env.TAKO_TAILSCALE_CLI = cli;
  process.env.TAKO_LINK_PORT = String(linkPort);
  const started = await Promise.allSettled(roots.map((dataDirRoot) => launchRestartableServer({ dataDirRoot, pathFirst: options.pathFirst, scripted: options.scripted, env: { TAKO_TEST_TAILNET_IN_PROCESS: "1", ...options.env }, instances: options.instances })));
  const close = async () => {
    await Promise.all(started.map((outcome) => (outcome.status === "fulfilled" ? outcome.value.close() : undefined)));
    await Promise.all(wires.map((wire) => wire.close()));
    ENV_KEYS.forEach((key, index) => { if (before[index] === undefined) delete process.env[key]; else process.env[key] = before[index]; });
    await removeTempDir(root);
  };
  const failed = started.find((outcome) => outcome.status === "rejected");
  if (failed) {
    await close();
    throw failed.reason;
  }
  const launched = started.map((outcome) => (outcome as PromiseFulfilledResult<RestartableServer>).value);
  const deadline = Date.now() + (options.readyMs ?? 15_000);
  for (;;) {
    const views = await Promise.all(launched.map(devices));
    if (views.every((view) => view.devices.filter((device) => device.online).length === hosts.length)) {
      const servers = launched.map((server, index): LinkedServer => {
        const { stop, start } = server;
        const id = views[index]!.devices.find((device) => device.self)!.id;
        const tailscaleOnline = (online: boolean) => { nodes[index]!.online = online; writeTailnet(); };
        const othersSeeItOffline = async () => (await Promise.all(launched.filter((other) => other !== server)
          .map((other) => devices(other).then((view) => !view.devices.some((device) => device.id === id && device.online), () => true)))).every(Boolean);
        const linked: LinkedServer = Object.assign(server, {
          host: hosts[index]!, address: addresses[index]!, id,
          stop: async () => {
            tailscaleOnline(false);
            for (const until = Date.now() + 15_000; !await othersSeeItOffline() && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 200));
            await stop();
          },
          stopKeepingTailscaleOnline: stop,
          startSignedOutOfTailscale: async () => {
            nodes[index]!.signedOut = true;
            writeTailnet();
            await start();
          },
          inTailnet: (present: boolean) => { nodes[index]!.missing = !present; writeTailnet(); },
          signInToTailscale: (user: number) => { nodes[index]!.user = user; writeTailnet(); },
          signedOutOfTailscale: (signedOut: boolean) => { nodes[index]!.signedOut = signedOut; writeTailnet(); },
          failTailscaleStatus: (times: number) => {
            const log = join(root, `failed-${randomUUID()}`);
            nodes[index]!.statusFails = { times, log };
            writeTailnet();
            return () => (existsSync(log) ? readFileSync(log, "utf8").length : 0);
          },
          takeAddressOf: (wire: LinkWire) => {
            wire.leadTo(addresses[index]!);
            Object.assign(nodes[index]!, { peersReachItAt: wire.address, missing: false });
            writeTailnet();
          },
          unlink: async () => {
            linked.signInToTailscale(STRANGER_USER + 1 + index);
            const lists = (view: DevicesView) => view.devices.some((device) => device.id === id);
            for (const until = Date.now() + 20_000; ;) {
              const views = await Promise.all(launched.map(devices));
              if (views.every((view, at) => at === index || !lists(view))) return;
              if (Date.now() > until) throw new Error(`${hosts[index]} is still linked: ${JSON.stringify(views)}`);
              await new Promise((resolve) => setTimeout(resolve, 200));
            }
          },
          relink: () => {
            nodes[index]!.user = OWNER_USER;
            writeTailnet();
          },
          start: async () => {
            Object.assign(nodes[index]!, { missing: false, signedOut: false });
            tailscaleOnline(true);
            await start();
            await listedOnlineByRunningPeers(linked, servers.filter((other) => other !== linked), options.readyMs ?? 15_000);
          },
        });
        return linked;
      });
      return { servers, linkPort, wires, close };
    }
    if (Date.now() > deadline) {
      await close();
      throw new Error(`the servers did not all list each other online: ${JSON.stringify(views)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
