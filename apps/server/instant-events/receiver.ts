import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import type { EventReply } from "../app-actions/runner-protocol.ts";
import { IDLE_HTTP_SERVER } from "../due-timer.ts";
import { readRawBytes } from "../webhook-ingress.ts";

export interface SentRequest {
  method: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body: string;
}

const PATH = /^\/hooks\/([0-9a-f]{64})$/u;
const AT_ONCE = 128;
const AT_ONCE_EACH = 32;
const NOT_A_PAGE = { "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" };

export function createEventReceiver({ known, deliver, missed }: { known(token: string): boolean; deliver(token: string, sent: SentRequest): Promise<EventReply>; missed(): void }): Server {
  const handling: string[] = [];

  async function answer(req: IncomingMessage): Promise<EventReply> {
    const url = new URL(req.url ?? "/", "http://localhost"), token = PATH.exec(url.pathname)?.[1];
    if (!token || !known(token)) return { status: 404 };
    if (handling.length >= AT_ONCE || handling.filter((one) => one === token).length >= AT_ONCE_EACH) {
      missed();
      return { status: 429 };
    }
    handling.push(token);
    try {
      const body = (await readRawBytes(req)).toString("utf8");
      const headers = Object.fromEntries(Object.entries(req.headers).map(([name, value]) => [name, String(value)]));
      return await deliver(token, { method: req.method ?? "POST", headers, query: Object.fromEntries(url.searchParams), body });
    } catch (error) {
      missed();
      throw error;
    } finally {
      handling.splice(handling.indexOf(token), 1);
    }
  }

  function send(res: ServerResponse, { status, headers, body }: EventReply): void {
    const text = typeof body === "string" ? body : body === undefined || body === null ? "" : JSON.stringify(body);
    res.writeHead(status, { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers, ...NOT_A_PAGE, ...(status === 404 ? { connection: "close" } : {}) });
    res.end(text);
  }

  const server = createServer({ ...IDLE_HTTP_SERVER, headersTimeout: 10_000, requestTimeout: 20_000 }, (req, res) => {
    answer(req).then((reply) => send(res, reply)).catch((error: unknown) => {
      if (!res.headersSent) send(res, { status: Number(Reflect.get(Object(error), "status")) || 500 });
      else res.destroy();
    });
  });
  server.maxConnections = 256;
  return server;
}
