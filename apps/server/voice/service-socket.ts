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
  /** Sends the first message, or makes the line at once when the service sends none before the page is through. */
  connected?(ws: WebSocket): (() => Line) | void;
  /** Each message until the service takes sound, answered then with what makes the line. A thrown `CallRefused` refuses the call. */
  opening?(data: RawData, binary: boolean, ws: WebSocket): (() => Line) | undefined;
  refusedBy?(status: number | undefined): Refusal;
  /** Security: `reason` is the service's own text and never goes into a log. */
  closedBy?(code: number, reason: string): Refusal;
}

export function openSocket<Line>({ url, headers, signal, log, connected, opening, refusedBy: statusMeans = refusedBy, closedBy = () => "service" }: Opening<Line>): Promise<Line> {
  return new Promise<Line>((resolve, reject) => {
    const ws = new WebSocket(url, { ...(headers ? { headers } : {}), handshakeTimeout: OPEN_TIMEOUT_MS, perMessageDeflate: false });
    const settle = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      ws.removeAllListeners();
    };
    const refuse = (why: Refusal, detail: string) => {
      log(`refused ${why} ${detail}`);
      settle();
      ws.on("error", () => {});
      ws.terminate();
      reject(new CallRefused(why, detail));
    };
    const cancel = () => refuse("network", "cancelled");
    const timer = setTimeout(() => refuse("network", "no answer in time"), OPEN_TIMEOUT_MS);
    signal.addEventListener("abort", cancel, { once: true });
    ws.once("unexpected-response", (_request, response) => refuse(statusMeans(response.statusCode), `HTTP ${response.statusCode}`));
    ws.once("error", () => refuse("network", "connection failed"));
    ws.once("close", (code, reason) => refuse(closedBy(code, String(reason)), `closed ${code}`));
    const begin = (start: (() => Line) | void) => {
      if (!start) return;
      settle();
      resolve(start());
    };
    ws.once("open", () => begin(connected?.(ws)));
    ws.on("message", (data, binary) => {
      try {
        begin(opening?.(data, binary, ws));
      } catch (error) {
        refuse(error instanceof CallRefused ? error.why : "service", error instanceof CallRefused ? error.message : "unreadable answer");
      }
    });
  });
}

/** Asks an address that only a good key can read. */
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
