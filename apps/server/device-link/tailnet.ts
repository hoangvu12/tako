import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { get, type IncomingMessage } from "node:http";
import { createRequire } from "node:module";
import { json } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";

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
const WINDOWS_SERVICE_PIPE = String.raw`\\.\pipe\ProtectedPrefix\Administrators\Tailscale\tailscaled`;
const STATUS_PATH = "/localapi/v0/status";
const SERVICE_HOST = "local-tailscaled.sock";

interface TailscalePipe {
  request(pipe: string, request: string, timeoutMs: number): Promise<string>;
}

export function tailscaleCli(dataDir: string): string | null {
  const named = process.env.TAKO_TAILSCALE_CLI?.trim();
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

async function statusFromSocket(): Promise<unknown> {
  const signal = AbortSignal.timeout(ANSWER_MS);
  try {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      get({ socketPath: LINUX_SERVICE_SOCKET, path: STATUS_PATH, headers: { Host: SERVICE_HOST }, agent: false, signal }, resolve).on("error", reject);
    });
    if (response.statusCode === 200) return await json(response);
    response.destroy();
    return null;
  } catch {
    return signal.aborted ? NO_ANSWER : null;
  }
}

export function statusInReply(reply: string): unknown {
  const [, head, body] = /^(HTTP\/1\.[01] 200 .*?)\r\n\r\n(.*)$/s.exec(reply) ?? [];
  if (head === undefined || body === undefined) return null;
  const promisedBytes = /^content-length: *(\d+)/im.exec(head)?.[1];
  if (promisedBytes !== undefined && Number(promisedBytes) !== Buffer.byteLength(body)) return null;
  return JSON.parse(body);
}

let pipeCallRunning = false;

async function statusFromPipe(): Promise<unknown> {
  if (pipeCallRunning) return null;
  const answered = new AbortController();
  try {
    // tailscaled on Windows answers 401 to a pipe opened without SECURITY_SQOS_PRESENT, which Node cannot set (Tailscale 1.104.6, Node 24).
    const { request } = createRequire(import.meta.url)("./tailscale-pipe.node") as TailscalePipe;
    const reply = request(WINDOWS_SERVICE_PIPE, `GET ${STATUS_PATH} HTTP/1.0\r\nHost: ${SERVICE_HOST}\r\n\r\n`, ANSWER_MS);
    pipeCallRunning = true;
    const ended = () => { pipeCallRunning = false; };
    reply.then(ended, ended);
    return await Promise.race([reply.then(statusInReply), delay(ANSWER_MS, NO_ANSWER, { signal: answered.signal })]);
  } catch (error) {
    return field(error, "code") === "ETIMEDOUT" ? NO_ANSWER : null;
  } finally {
    answered.abort();
  }
}

async function statusFromService(cli: string): Promise<unknown> {
  if (!tailscaleCandidates().includes(cli)) return null;
  if (process.platform === "linux") return statusFromSocket();
  if (process.platform === "win32") return statusFromPipe();
  return null;
}

const isObject = (value: unknown): boolean => typeof value === "object" && value !== null && !Array.isArray(value);

function isStatus(value: unknown): boolean {
  const state = field(value, "BackendState"), peers = field(value, "Peer");
  if (typeof state !== "string") return false;
  if (state !== "Running") return true;
  return nodeOf(field(value, "Self")) !== null && (peers === null || (isObject(peers) && Object.values(peers as object).every(isObject)));
}

async function readStatus(cli: string, askService: (cli: string) => Promise<unknown>): Promise<unknown> {
  const fromService = await askService(cli);
  return fromService === NO_ANSWER || isStatus(fromService) ? fromService : runJson(cli, ["status", "--json"]);
}

const field = (value: unknown, key: string): unknown => (value && typeof value === "object" ? Reflect.get(value, key) : undefined);

function nodeOf(raw: unknown): TailnetNode | null {
  const userId = field(raw, "UserID"), hostName = field(raw, "HostName"), ips = field(raw, "TailscaleIPs");
  const address = Array.isArray(ips) ? ips.find((ip): ip is string => typeof ip === "string" && ip.includes(".")) : undefined;
  if (typeof userId !== "number" || typeof hostName !== "string" || !address) return null;
  return { userId, hostName, address, online: field(raw, "Online") === true };
}

export async function readTailnet(cli: string, askService = statusFromService): Promise<Tailnet | null | typeof NO_ANSWER> {
  const status = await readStatus(cli, askService);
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
