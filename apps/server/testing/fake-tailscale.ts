#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface FakeNode { ip: string; user: number; host: string; online?: boolean; dataDirRoot?: string; peersReachItAt?: string; missing?: boolean; funnel?: "ask-owner"; served?: Record<string, unknown>; signedOut?: boolean; serveStatusFails?: boolean; offTakesMs?: number; statusFails?: { times: number; log: string } }

const [command, ...rest] = process.argv.slice(2);
const nodes = (JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "tailnet.json"), "utf8")) as { nodes: FakeNode[] }).nodes;
const dataDir = process.env.DUSK_DATA_DIR ?? "";
const own = nodes.find((node) => node.dataDirRoot && dataDir.startsWith(node.dataDirRoot));
const view = (node: FakeNode, ip = node.ip) => ({ HostName: node.host, UserID: node.user, TailscaleIPs: [ip], Online: node.online !== false });

if (command === "status" && rest.includes("--json")) {
  const self = own;
  if (self?.statusFails) {
    const { times, log } = self.statusFails;
    if (!existsSync(log) || readFileSync(log, "utf8").length < times) {
      appendFileSync(log, "x");
      process.exit(1);
    }
  }
  if (!self || self.signedOut) {
    console.log(JSON.stringify({ BackendState: "NeedsLogin" }));
    process.exit(0);
  }
  const peers = nodes.filter((node) => node !== self && !node.missing);
  console.log(JSON.stringify({ BackendState: "Running", Self: { ...view(self), DNSName: `${self.host}.fake.ts.net.` }, Peer: Object.fromEntries(peers.map((node) => [`nodekey:${node.ip}`, view(node, node.peersReachItAt)])) }));
  process.exit(0);
}
if (command === "whois" && rest[0] === "--json") {
  const node = nodes.find((candidate) => candidate.ip === rest[1] && !candidate.missing);
  if (!node) {
    console.error("peer not found");
    process.exit(1);
  }
  console.log(JSON.stringify({ Node: { Name: `${node.host}.fake.ts.net.` }, UserProfile: { ID: node.user, LoginName: `user${node.user}@fake` } }));
  process.exit(0);
}
const funnelFile = join(dirname(fileURLToPath(import.meta.url)), `funnel-${own?.host}.json`);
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
