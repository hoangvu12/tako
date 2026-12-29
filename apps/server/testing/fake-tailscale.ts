#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface FakeNode { ip: string; user: number; host: string; online?: boolean; dataDirRoot?: string; peersReachItAt?: string; missing?: boolean; funnel?: "ask-owner"; served?: Record<string, unknown>; signedOut?: boolean; serveStatusFails?: boolean; offTakesMs?: number; statusFails?: { times: number; log: string } }

interface Tailnet { nodes: FakeNode[]; own?: FakeNode }

function tailnetIn(folder: string, dataDir: string): Tailnet {
  const { nodes } = JSON.parse(readFileSync(join(folder, "tailnet.json"), "utf8")) as { nodes: FakeNode[] };
  return { nodes, own: nodes.find((node) => node.dataDirRoot && dataDir.startsWith(node.dataDirRoot)) };
}

const view = (node: FakeNode, ip = node.ip) => ({ HostName: node.host, UserID: node.user, TailscaleIPs: [ip], Online: node.online !== false });

function status({ nodes, own }: Tailnet): object | null {
  if (own?.statusFails) {
    const { times, log } = own.statusFails;
    if (!existsSync(log) || readFileSync(log, "utf8").length < times) {
      appendFileSync(log, "x");
      return null;
    }
  }
  if (!own || own.signedOut) return { BackendState: "NeedsLogin" };
  const others = nodes.filter((node) => node !== own && !node.missing);
  const peers = others.map((node) => view(node, node.peersReachItAt));
  const callersBehindAWire = others.filter((node) => node.peersReachItAt).map((node) => ({ ...view(node), Online: false }));
  return { BackendState: "Running", Self: { ...view(own), DNSName: `${own.host}.fake.ts.net.` }, Peer: Object.fromEntries([...peers, ...callersBehindAWire].map((peer) => [`nodekey:${peer.TailscaleIPs[0]}`, peer])) };
}

function whois({ nodes }: Tailnet, ip: string | undefined): object | null {
  const node = nodes.find((candidate) => candidate.ip === ip && !candidate.missing);
  return node ? { Node: { Name: `${node.host}.fake.ts.net.` }, UserProfile: { ID: node.user, LoginName: `user${node.user}@fake` } } : null;
}

export function readAnswer(folder: string, dataDir: string, [command, ...rest]: string[]): object | null | undefined {
  if (command === "status" && rest.includes("--json")) return status(tailnetIn(folder, dataDir));
  if (command === "whois" && rest[0] === "--json") return whois(tailnetIn(folder, dataDir), rest[1]);
  return undefined;
}

export async function runCli(): Promise<void> {
  const args = process.argv.slice(2), [command, ...rest] = args;
  const folder = dirname(fileURLToPath(import.meta.url)), dataDir = process.env.TAKO_DATA_DIR ?? "";
  const read = readAnswer(folder, dataDir, args);
  if (read !== undefined) {
    if (read) console.log(JSON.stringify(read));
    process.exit(read ? 0 : 1);
  }
  const { own } = tailnetIn(folder, dataDir);
  const funnelFile = join(folder, `funnel-${own?.host}.json`);
  const funnel = (): Record<string, unknown> => existsSync(funnelFile) ? JSON.parse(readFileSync(funnelFile, "utf8")) as Record<string, unknown> : own?.served ?? {};
  if (command === "serve" && rest.join(" ") === "status --json") {
    if (own?.serveStatusFails) process.exit(1);
    console.log(JSON.stringify(funnel()));
    process.exit(0);
  }
  if (command === "funnel") {
    const port = rest.find((one) => one.startsWith("--https="))?.slice(8), path = rest.find((one) => one.startsWith("--set-path="))?.slice(11), last = rest.at(-1)!;
    if (last === "off") {
      await new Promise((resolve) => setTimeout(resolve, own?.offTakesMs ?? 0));
      writeFileSync(funnelFile, "{}");
      process.exit(0);
    }
    if (own?.funnel === "ask-owner") {
      console.log("\nFunnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=nFAKE\n");
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }
    const at = `${own?.host}.fake.ts.net:${port}`;
    writeFileSync(funnelFile, JSON.stringify({ TCP: { [port!]: { HTTPS: true } }, Web: { [at]: { Handlers: { [path!]: { Proxy: last } } } }, AllowFunnel: { [at]: true } }));
    process.exit(0);
  }
  console.error(`fake-tailscale: unsupported ${process.argv.slice(2).join(" ")}`);
  process.exit(2);
}

if (import.meta.main) await runCli();
