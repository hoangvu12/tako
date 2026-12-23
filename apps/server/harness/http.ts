import type { IncomingMessage, ServerResponse } from "node:http";

import { sendTunnelJson } from "./tunnel-gzip.ts";

export { gzipTunnelReplies } from "./tunnel-gzip.ts";

const jsonHooks = new WeakMap<ServerResponse, (body: unknown) => unknown>();
const parsedBodies = new WeakMap<IncomingMessage, unknown>();

/** Every JSON body sent on this response passes through `hook` (it may return a narrowed copy); later hooks run after earlier ones. */
export function onJsonBody(res: ServerResponse, hook: (body: unknown) => unknown): void {
  const previous = jsonHooks.get(res);
  jsonHooks.set(res, previous ? (body) => hook(previous(body)) : hook);
}

export function parsedBodyOf(req: IncomingMessage): unknown {
  return parsedBodies.get(req);
}

const bodyChecks = new WeakMap<IncomingMessage, (body: unknown) => { status: number; error: string } | null>();

/** Every JSON body read from this request passes `check` first: a refusal fails the read with its status, so the route
 * answers it as it answers a body it cannot read. Earlier checks run first. */
export function onParsedBody(req: IncomingMessage, check: (body: unknown) => { status: number; error: string } | null): void {
  const previous = bodyChecks.get(req);
  bodyChecks.set(req, previous ? (body) => previous(body) ?? check(body) : check);
}

export function json(res: ServerResponse, status: number, body: unknown) {
  const hook = jsonHooks.get(res);
  const data = JSON.stringify(hook ? hook(body) : body);
  const headers = { "content-type": "application/json" };
  if (sendTunnelJson(res, status, headers, data)) return;
  res.writeHead(status, headers);
  res.end(data);
}

/** Answers JSON however long the work takes: a caller on Node's fetch (undici 7.29) gives up after 300 s without a byte. */
export async function jsonWhenReady(res: ServerResponse, work: Promise<unknown>): Promise<void> {
  const keepOpen = setInterval(() => {
    if (!res.headersSent) res.writeHead(200, { "content-type": "application/json" });
    res.write(" ");
  }, 60_000);
  try {
    const body = await work;
    if (!res.headersSent) return json(res, 200, body);
    res.end(JSON.stringify(jsonHooks.get(res)?.(body) ?? body));
  } catch (error) {
    if (!res.headersSent) throw error;
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  } finally {
    clearInterval(keepOpen);
  }
}

const peekedBodies = new WeakMap<IncomingMessage, Buffer>();

export async function peekBody(req: IncomingMessage, limit = 1_000_000): Promise<Buffer> {
  const bytes = peekedBodies.get(req) ?? await collectBody(req, limit);
  peekedBodies.set(req, bytes);
  return bytes;
}

export const replacePeekedBody = (req: IncomingMessage, bytes: Buffer): void => void peekedBodies.set(req, bytes);

export const peekedBody = (req: IncomingMessage): Buffer | undefined => peekedBodies.get(req);

function collectBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const peeked = peekedBodies.get(req);
  if (peeked) return peeked.length > limit ? Promise.reject(Object.assign(new Error("body too large"), { status: 413 })) : Promise.resolve(peeked);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let done = false;
    const fail = (status: number, msg: string) => {
      if (done) return;
      done = true;
      reject(Object.assign(new Error(msg), { status }));
    };
    req.on("data", (c) => {
      if (done) return;
      bytes += typeof c === "string" ? Buffer.byteLength(c) : c.length;
      if (bytes > limit) {
        // Keep draining but stop retaining attacker-controlled bytes; destroying the request would lose the 413.
        return fail(413, "body too large");
      }
      chunks.push(typeof c === "string" ? Buffer.from(c) : c);
    });
    req.on("end", () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (e) => fail(400, e instanceof Error ? e.message : String(e)));
  });
}

export async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<any> {
  const data = (await collectBody(req, limit)).toString("utf8");
  let body: any;
  try {
    body = data ? JSON.parse(data) : {};
  } catch {
    throw Object.assign(new Error("invalid JSON body"), { status: 400 });
  }
  const refused = bodyChecks.get(req)?.(body);
  if (refused) throw Object.assign(new Error(refused.error), { status: refused.status });
  parsedBodies.set(req, body);
  return body;
}
