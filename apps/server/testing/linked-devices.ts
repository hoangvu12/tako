import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
  process.env.TAKO_LINK_PORT = String(port);
  const devices = nodes.map((node): LinkedDevice => {
    const cliDir = join(root, `${node.host}-cli`);
    copyFileSync(FAKE, join(cliDir, "fake-tailscale.ts"));
    const cli = join(cliDir, "tailscale.mjs");
    writeFileSync(cli, `process.env.TAKO_DATA_DIR = ${JSON.stringify(node.dataDirRoot)};\nawait (await import("./fake-tailscale.ts")).runCli();\n`);
    process.env.TAKO_TAILSCALE_CLI = cli;
    const dataDir = node.dataDirRoot!;
    mkdirSync(dataDir, { recursive: true });
    const link = startDeviceLink({ dataDir, id: `device-${node.host}`, headless: true, home: () => home(dataDir), webAddresses: () => ({ ports: [], hosts: [] }), onTailnetAddress: () => {} });
    return {
      dataDir, link, cli, address: { host: node.ip, port },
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
  delete process.env.TAKO_TAILSCALE_CLI;
  delete process.env.TAKO_LINK_PORT;
  return {
    devices,
    async close() {
      await Promise.all(devices.map(({ link }) => link.stop()));
      await removeTempDir(root);
    },
  };
}
