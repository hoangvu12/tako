// Never log Tailscale's raw stderr (it can contain auth keys and node names): failures are classified into a closed set.
import { execFile } from "node:child_process";

import { tailscaleCandidates, tailscaleEnvironment } from "./device-link/network-addresses.ts";
import { cliCommand } from "./device-link/tailnet.ts";

export interface TailscaleStatus {
  cli: string;
  dnsName: string | null;
  addresses: string[];
  backendState: string;
  online: boolean;
}

export type TailscaleFailure =
  | "not-installed"
  | "not-logged-in"
  | "not-running"
  | "no-magicdns"
  | "needs-operator"
  | "https-not-enabled"
  | "unknown";

export function classifyTailscaleStderr(text: string): TailscaleFailure {
  const t = text.toLowerCase();
  if (/not logged in|logged out|needs login|please log in/.test(t)) return "not-logged-in";
  if (/is tailscale running|tailscaled is not running|connection refused|failed to connect to local tailscaled/.test(t)) return "not-running";
  if (/access denied|permission denied|operator|must be root|not permitted/.test(t)) return "needs-operator";
  if (/https is not enabled|enable https|cert|tls certs/.test(t)) return "https-not-enabled";
  if (/magicdns/.test(t)) return "no-magicdns";
  return "unknown";
}

export function explainTailscaleFailure(reason: TailscaleFailure): string {
  switch (reason) {
    case "not-installed":
      return "Tailscale is not installed: https://tailscale.com/download";
    case "not-logged-in":
      return "Tailscale is installed but not signed in: run `tailscale up` (or sign in from the Tailscale app)";
    case "not-running":
      return "Tailscale is not running: start it, then try again";
    case "no-magicdns":
      return "this machine has no MagicDNS name: enable MagicDNS in the tailnet's DNS settings";
    case "needs-operator":
      return "Tailscale refused: on Linux run `sudo tailscale set --operator=$USER` once, then try again";
    case "https-not-enabled":
      return "HTTPS certificates are off for this tailnet: enable them in the admin console (DNS → HTTPS Certificates)";
    default:
      return "Tailscale reported an error; run `tailscale status` and `tailscale serve status` to see it";
  }
}

function run(cli: string, args: string[], timeoutMs: number, enough?: RegExp): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    const child = execFile(
      ...cliCommand(cli, args),
      { timeout: timeoutMs, killSignal: "SIGKILL", windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: tailscaleEnvironment() },
      (error, stdout, stderr) => {
        const code = error && "code" in error && typeof error.code === "number" ? error.code : error ? null : 0;
        resolve({ ok: !error, stdout: String(stdout ?? ""), stderr: String(stderr ?? ""), code });
      },
    );
    if (!enough) return;
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream?.on("data", (chunk) => { said += chunk; if (enough.test(said)) child.kill("SIGKILL"); });
  });
}

export function parseTailscaleStatus(cli: string, stdout: string): TailscaleStatus | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const self = Reflect.get(Object(parsed), "Self");
  const dns = Reflect.get(Object(self), "DNSName");
  const ips = Reflect.get(Object(self), "TailscaleIPs");
  const state = Reflect.get(Object(parsed), "BackendState");
  return {
    cli,
    dnsName: typeof dns === "string" && dns ? dns.replace(/\.$/, "") : null,
    addresses: Array.isArray(ips) ? ips.filter((v): v is string => typeof v === "string") : [],
    backendState: typeof state === "string" ? state : "unknown",
    online: Reflect.get(Object(self), "Online") !== false,
  };
}

export async function tailscaleStatus(candidates = tailscaleCandidates()): Promise<{ status: TailscaleStatus } | { failure: TailscaleFailure }> {
  let sawCli = false;
  for (const cli of candidates) {
    const result = await run(cli, ["status", "--json"], 5_000);
    if (!result.ok && !result.stdout && result.code === null) continue;
    sawCli = true;
    const status = parseTailscaleStatus(cli, result.stdout);
    if (status) {
      if (status.backendState === "NeedsLogin") return { failure: "not-logged-in" };
      if (status.backendState !== "Running") return { failure: "not-running" };
      return { status };
    }
    if (result.stderr) return { failure: classifyTailscaleStderr(result.stderr) };
  }
  return { failure: sawCli ? "unknown" : "not-installed" };
}

export async function tailscaleServe(
  status: TailscaleStatus,
  localPort: number,
  httpsPort = 443,
): Promise<{ origin: string } | { failure: TailscaleFailure }> {
  if (!status.dnsName) return { failure: "no-magicdns" };
  const result = await run(status.cli, ["serve", "--bg", `--https=${httpsPort}`, `http://127.0.0.1:${localPort}`], 20_000);
  if (!result.ok) return { failure: classifyTailscaleStderr(result.stderr || result.stdout) };
  return { origin: httpsPort === 443 ? `https://${status.dnsName}` : `https://${status.dnsName}:${httpsPort}` };
}

/** 443 is where `tako serve --tailscale` puts the whole app, and Tailscale makes public by port, not by path. */
const FUNNEL_PORT = 8443;
const FUNNEL = [`--https=${FUNNEL_PORT}`, "--set-path=/hooks"];
const ALLOW_LINK = /https:\/\/login\.tailscale\.com\/\S+(?=\s)/u;
const localHooks = (port: number) => `http://127.0.0.1:${port}/hooks`;

interface ServeConfig { TCP?: Record<string, { TCPForward?: string }>; Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }> }

async function onFunnelPort(cli: string): Promise<{ others: boolean; hooks?: string } | { failure: TailscaleFailure }> {
  const { ok, stdout, stderr } = await run(cli, ["serve", "status", "--json"], 10_000);
  if (!ok) return { failure: classifyTailscaleStderr(stderr || stdout) };
  const { TCP = {}, Web = {} } = JSON.parse(stdout || "{}") as ServeConfig;
  const handlers = Object.entries(Web).filter(([host]) => host.endsWith(`:${FUNNEL_PORT}`)).flatMap(([, { Handlers = {} }]) => Object.entries(Handlers));
  return { others: Boolean(TCP[FUNNEL_PORT]?.TCPForward) || handlers.some(([path]) => path !== "/hooks"), hooks: handlers.find(([path]) => path === "/hooks")?.[1].Proxy };
}

export async function openFunnel(status: TailscaleStatus, localPort: number): Promise<{ address: string } | { allowAt: string } | { taken: true } | { failure: TailscaleFailure }> {
  if (!status.dnsName) return { failure: "no-magicdns" };
  const found = await onFunnelPort(status.cli);
  if ("failure" in found) return found;
  const { others, hooks = localHooks(localPort) } = found;
  if (others || hooks !== localHooks(localPort)) return { taken: true };
  const result = await run(status.cli, ["funnel", "--bg", ...FUNNEL, localHooks(localPort)], 20_000, ALLOW_LINK);
  const allowAt = ALLOW_LINK.exec(`${result.stdout}\n${result.stderr}\n`)?.[0];
  if (allowAt) return { allowAt };
  if (!result.ok) return { failure: classifyTailscaleStderr(result.stderr || result.stdout) };
  return { address: `https://${status.dnsName}:${FUNNEL_PORT}/hooks` };
}

export async function closeFunnel(status: TailscaleStatus, localPort: number): Promise<boolean> {
  const before = await onFunnelPort(status.cli);
  if ("failure" in before) return false;
  if (before.hooks !== localHooks(localPort)) return true;
  await run(status.cli, ["funnel", ...FUNNEL, "off"], 10_000);
  const after = await onFunnelPort(status.cli);
  return !("failure" in after) && after.hooks !== localHooks(localPort);
}

export async function tailscaleServeOff(status: TailscaleStatus, httpsPort = 443): Promise<void> {
  await run(status.cli, ["serve", `--https=${httpsPort}`, "off"], 10_000);
}
