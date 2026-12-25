import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { get, type IncomingMessage } from "node:http";
import { json } from "node:stream/consumers";

import { searchPath, tailscaleCandidates, tailscaleEnvironment } from "./network-addresses.ts";
import { findCliCandidates, throwawayWorkspace } from "../env-path.ts";

export interface TailnetNode {
  userId: number;
  hostName: string;
  address: string;
  online: boolean;
}

export interface Tailnet {
  self: TailnetNode;
  peers: TailnetNode[];
}

export const NO_ANSWER = "no-answer";
const ANSWER_MS = 5_000;
const LINUX_SERVICE_SOCKET = "/var/run/tailscale/tailscaled.sock";

const namedCli = (): string | undefined => process.env.TAKO_TAILSCALE_CLI?.trim();

export function tailscaleCli(dataDir: string): string | null {
  const named = namedCli();
  if (named) return named;
  if (throwawayWorkspace(dataDir)) return null;
  return tailscaleCandidates().find((cli) => existsSync(cli)) ?? "tailscale";
}

export const cliCommand = (cli: string, args: string[]): [file: string, args: string[]] => /\.(?:ts|mjs|js)$/.test(cli) ? [process.execPath, [cli, ...args]] : [cli, args];

function runJson(cli: string, args: string[]): Promise<unknown> {
  if (findCliCandidates(cli, searchPath()).length === 0) return Promise.resolve(NO_ANSWER);
  const [file, argv] = cliCommand(cli, args);
  return new Promise((resolve) => {
    execFile(file, argv, { timeout: ANSWER_MS, killSignal: "SIGKILL", windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: tailscaleEnvironment() }, (error, stdout) => {
      if (error) return resolve(NO_ANSWER);
      try { resolve(JSON.parse(String(stdout))); } catch { resolve(NO_ANSWER); }
    });
  });
}

async function statusFromService(): Promise<unknown> {
  const signal = AbortSignal.timeout(ANSWER_MS);
  try {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      get({ socketPath: LINUX_SERVICE_SOCKET, path: "/localapi/v0/status", headers: { Host: "local-tailscaled.sock" }, agent: false, signal }, resolve).on("error", reject);
    });
    if (response.statusCode === 200) return await json(response);
    response.destroy();
    return null;
  } catch {
    return signal.aborted ? NO_ANSWER : null;
  }
}

async function readStatus(cli: string): Promise<unknown> {
  // tailscaled on Windows answers 401 to a pipe opened without SECURITY_SQOS_PRESENT, which Node cannot set (Tailscale 1.104.6, Node 24).
  const fromService = process.platform === "linux" && !namedCli() ? await statusFromService() : null;
  return fromService ?? runJson(cli, ["status", "--json"]);
}

const field = (value: unknown, key: string): unknown => (value && typeof value === "object" ? Reflect.get(value, key) : undefined);

function nodeOf(raw: unknown): TailnetNode | null {
  const userId = field(raw, "UserID"), hostName = field(raw, "HostName"), ips = field(raw, "TailscaleIPs");
  const address = Array.isArray(ips) ? ips.find((ip): ip is string => typeof ip === "string" && ip.includes(".")) : undefined;
  if (typeof userId !== "number" || typeof hostName !== "string" || !address) return null;
  return { userId, hostName, address, online: field(raw, "Online") === true };
}

export async function readTailnet(cli: string): Promise<Tailnet | null | typeof NO_ANSWER> {
  const status = await readStatus(cli);
  if (status === NO_ANSWER) return NO_ANSWER;
  if (field(status, "BackendState") !== "Running") return null;
  const self = nodeOf(field(status, "Self"));
  if (!self) return null;
  const peers = Object.values(field(status, "Peer") ?? {}).map(nodeOf).filter((peer): peer is TailnetNode => peer !== null);
  return { self, peers };
}

export async function tailnetUserOf(cli: string, address: string): Promise<number | null> {
  const id = field(field(await runJson(cli, ["whois", "--json", address]), "UserProfile"), "ID");
  return typeof id === "number" ? id : null;
}
