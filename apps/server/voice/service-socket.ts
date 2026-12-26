import type { IncomingHttpHeaders } from "node:http";
import { WebSocket, type RawData } from "ws";

import { CallRefused, type CloseReason, type KeyVerdict } from "./contract.ts";

export const OPEN_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 2_000;

type Refusal = Exclude<CloseReason, "done">;

export const refusedBy = (status: number | undefined): Refusal =>
  status === 401 || status === 403 ? "refused" : status === 402 || status === 429 ? "allowance" : "service";

export const traceSince = (trace: ((line: string) => void) | undefined) => {
  const startedAt = Date.now();
  return (line: string): void => trace?.(`+${Date.now() - startedAt} ms ${line}`);
};

export function jsonIn<Message>(data: RawData): Message | null {
  try { return JSON.parse(String(data)) as Message; }
  catch { return null; }
}

export function closeSocket(ws: WebSocket): void {
  ws.close(1000);
  setTimeout(() => ws.terminate(), CLOSE_TIMEOUT_MS).unref();
}

export interface Opening<Line> {
  url: string;
  headers?: Record<string, string>;
  signal: AbortSignal;
  log(line: string): void;
  line: { onOpen(ws: WebSocket): Line } | { greet?(ws: WebSocket): void; onMessage(data: RawData, binary: boolean, ws: WebSocket): (() => Line) | undefined };
  refusedBy?(status: number | undefined, headers: IncomingHttpHeaders): Refusal | CallRefused;
  closedBy?(code: number, reason: string): Refusal | CallRefused;
}

/** Security: the service writes this text and could repeat the key or a signed address in it. */
export const withoutSecrets = (reason: string): string => reason.replace(/\S{16,}/g, "[…]").replace(/\s+/g, " ");

export function openSocket<Line>({ url, headers, signal, log, line, refusedBy: statusMeans = refusedBy, closedBy = () => "service" }: Opening<Line>): Promise<Line> {
  return new Promise<Line>((resolve, reject) => {
    const ws = new WebSocket(url, { ...(headers ? { headers } : {}), handshakeTimeout: OPEN_TIMEOUT_MS, perMessageDeflate: false });
    const settle = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      ws.removeAllListeners();
    };
    const refuse = (cause: Refusal | CallRefused, detail: string, reason = "") => {
      const refusal = cause instanceof CallRefused ? cause : new CallRefused(cause, detail);
      log(`refused ${refusal.why} ${refusal.message} ${withoutSecrets(reason)}`.trimEnd());
      settle();
      ws.on("error", () => {});
      ws.terminate();
      reject(refusal);
    };
    const cancel = () => refuse("network", "cancelled");
    const timer = setTimeout(() => refuse("network", "no answer in time"), OPEN_TIMEOUT_MS);
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });
    ws.once("unexpected-response", (_request, response) => refuse(statusMeans(response.statusCode, response.headers), `HTTP ${response.statusCode}`));
    ws.once("error", () => refuse("network", "connection failed"));
    ws.once("close", (code, reason) => refuse(closedBy(code, String(reason)), `closed ${code}`, String(reason)));
    const begin = (start: () => Line) => {
      settle();
      resolve(start());
    };
    if ("onOpen" in line) {
      ws.once("open", () => begin(() => line.onOpen(ws)));
      return;
    }
    ws.once("open", () => line.greet?.(ws));
    ws.on("message", (data, binary) => {
      try {
        const start = line.onMessage(data, binary, ws);
        if (start) begin(start);
      } catch (error) {
        refuse(error instanceof CallRefused ? error : "service", "unreadable answer");
      }
    });
  });
}

export async function askWithKey(url: string, headers: Record<string, string>, signal: AbortSignal, means: (status: number, body: string) => KeyVerdict): Promise<KeyVerdict> {
  try {
    const response = await fetch(url, { headers, redirect: "error", signal });
    if (response.ok) {
      await response.body?.cancel();
      return { ok: true };
    }
    return means(response.status, await response.text());
  } catch {
    return { ok: false, reason: "unreachable" };
  }
}
