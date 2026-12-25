import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { vi } from "vite-plus/test";

import { startDeviceLink, type DeviceLink } from "../device-link/link.ts";
import { removeTempDir } from "./cleanup.ts";
import type { FakeNode } from "./fake-tailscale.ts";
import { freePortBlock } from "./ports.ts";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fake-tailscale.ts");
const OWNER = 1001;

export interface LinkedDevice {
  dataDir: string;
  link: DeviceLink;
  address: { host: string; port: number };
  away(away: boolean): void;
  cli: string;
  tailscale(change: Partial<FakeNode>): void;
}

export async function linkDevices(names: readonly string[], home: (dataDir: string) => string | null): Promise<{ devices: LinkedDevice[]; close(): Promise<void> }> {
  const root = mkdtempSync(join(tmpdir(), "tako-linked-devices-"));
  const nodes = names.map((host, index): FakeNode => ({ ip: `127.0.0.${index + 2}`, user: OWNER, host, dataDirRoot: join(root, host) }));
  const writeTailnet = () => { for (const { host } of nodes) writeFileSync(join(root, `${host}-cli`, "tailnet.json"), JSON.stringify({ nodes })); };
  for (const { host } of nodes) mkdirSync(join(root, `${host}-cli`), { recursive: true });
  writeTailnet();
  const port = await freePortBlock([0]);
  for (const node of nodes) {
    const cliDir = join(root, `${node.host}-cli`);
    copyFileSync(FAKE, join(cliDir, "fake-tailscale.ts"));
    writeFileSync(join(cliDir, "tailscale.mjs"), `process.env.TAKO_DATA_DIR = ${JSON.stringify(node.dataDirRoot)};\nawait (await import("./fake-tailscale.ts")).runCli();\n`);
    mkdirSync(node.dataDirRoot!, { recursive: true });
  }
  const startLink = ({ host, dataDirRoot }: FakeNode, onTailnetAddress = () => {}): DeviceLink => {
    process.env.TAKO_LINK_PORT = String(port);
    process.env.TAKO_TAILSCALE_CLI = join(root, `${host}-cli`, "tailscale.mjs");
    const link = startDeviceLink({ dataDir: dataDirRoot!, id: `device-${host}`, headless: true, home: () => home(dataDirRoot!), webAddresses: () => ({ ports: [], hosts: [] }), onTailnetAddress });
    delete process.env.TAKO_TAILSCALE_CLI;
    delete process.env.TAKO_LINK_PORT;
    return link;
  };
  const listening = await Promise.all(nodes.slice(0, -1).map((node) => new Promise<DeviceLink>((resolve) => { const link = startLink(node, () => resolve(link)); })));
  const links: DeviceLink[] = [];
  for (const node of nodes.toReversed()) {
    await listening[nodes.indexOf(node)]?.stop();
    const link = startLink(node);
    await vi.waitUntil(() => link.devices().filter(({ online }) => online).length === nodes.length, { timeout: 20_000, interval: 10 });
    links.unshift(link);
  }
  const devices = nodes.map((node, index): LinkedDevice => {
    return {
      dataDir: node.dataDirRoot!, link: links[index]!, cli: join(root, `${node.host}-cli`, "tailscale.mjs"), address: { host: node.ip, port },
      tailscale(change) {
        Object.assign(node, change);
        writeTailnet();
      },
      away(away) {
        Object.assign(node, { signedOut: away, online: !away });
        writeTailnet();
      },
    };
  });
  return {
    devices,
    async close() {
      await Promise.all(devices.map(({ link }) => link.stop()));
      await removeTempDir(root);
    },
  };
}
