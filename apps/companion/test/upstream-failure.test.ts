// A fake harness, so the failure happens on demand: after the phone's response
// has opened, when writeHead would throw ERR_HTTP_HEADERS_SENT.
import { createServer, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { createProxyHandler, type ProxyOptions } from "../src/proxy.ts";
import { MAX_SSE_EVENT_BYTES } from "../src/wire.ts";
import { testServers } from "./servers.ts";

const { listen, close } = testServers();
afterEach(close);

const sidecar = async (harnessPort: number, options: Partial<ProxyOptions> = {}): Promise<string> => {
  const port = await listen(createServer(
    createProxyHandler({
      harnessPort,
      authenticate: () => ({ cloudDesktopAccess: true, browserControlAccess: false }),
      redeem: () => ({ error: "not in this test" }),
      serverName: () => "Ada's computer",
      ...options,
    }),
  ));
  return `http://127.0.0.1:${port}`;
};

const stand = async (harness: Server, options?: Partial<ProxyOptions>): Promise<string> => sidecar(await listen(harness), options);

/** Vitest would report these only as a mysteriously dead worker. */
const watchingForCrashes = async (body: () => Promise<void>): Promise<Error[]> => {
  const escaped: Error[] = [];
  const onUncaught = (error: Error) => escaped.push(error);
  process.on("uncaughtException", onUncaught);
  try {
    await body();
    await new Promise((r) => setTimeout(r, 200));
  } finally {
    process.off("uncaughtException", onUncaught);
  }
  return escaped;
};

describe("an upstream that fails mid-stream", () => {
  it("does not take the sidecar down with it", async () => {
    let opened: ServerResponse | undefined;
    const base = await stand(
      createServer((_req, res) => {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        res.write('id: a:1\ndata: {"kind":"hello"}\n\n');
        opened = res;
        setTimeout(() => res.socket?.destroy(), 50);
      }),
    );

    const escaped = await watchingForCrashes(async () => {
      const res = await fetch(`${base}/api/events`, { headers: { authorization: "Bearer tako_x" } });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      try {
        for await (const _chunk of res.body as unknown as AsyncIterable<Uint8Array>) void _chunk;
      } catch {
      }
    });

    expect(opened).toBeDefined();
    expect(escaped).toEqual([]);

    const after = await fetch(`${base}/api/health`, { headers: { authorization: "Bearer tako_x" } });
    expect(after.status).toBe(502);
  }, 20_000);

  it("ends the phone's request when an image stops half way", async () => {
    const base = await stand(
      createServer((_req, res) => {
        res.writeHead(200, { "content-type": "image/png", "content-length": "100000" });
        res.write(Buffer.alloc(1000, 1));
        setTimeout(() => res.socket?.destroy(), 40);
      }),
    );

    const escaped = await watchingForCrashes(async () => {
      const res = await fetch(`${base}/api/threads/t1/messages/m1/image`, {
        headers: { authorization: "Bearer tako_x" },
      });
      expect(res.status).toBe(200);
      await expect(
        Promise.race([
          res.arrayBuffer().then(() => "finished"),
          new Promise((resolve) => setTimeout(() => resolve("hung"), 4_000)),
        ]).catch(() => "failed"),
      ).resolves.not.toBe("hung");
    });
    expect(escaped).toEqual([]);
  }, 20_000);
});

describe("a harness that is down, silent or endless", () => {
  const headers = { authorization: "Bearer tako_x" };

  it("says the harness is down rather than hanging, when it is", async () => {
    const res = await fetch(`${await sidecar(1)}/api/bots`, { headers });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Tako is not running on this computer" });
  });

  it("gives up on a harness that accepts a connection and then goes quiet", async () => {
    const base = await stand(createServer(() => {}), { headersTimeoutMs: 300 });
    const started = Date.now();
    const res = await fetch(`${base}/api/bots`, { headers });
    expect(res.status).toBe(504);
    expect(((await res.json()) as { error: string }).error).toContain("did not respond");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("hangs up on the harness when the device disappears", async () => {
    let upstreamClosed: () => void;
    let upstreamReached: () => void;
    const closed = new Promise<void>((r) => (upstreamClosed = r));
    const reached = new Promise<void>((r) => (upstreamReached = r));
    const base = await stand(createServer((_req, res) => {
      res.on("error", () => {});
      res.on("close", () => upstreamClosed());
      res.writeHead(200, { "content-type": "application/json" });
      res.write('{"bots":[');
      upstreamReached();
    }));
    const abort = new AbortController();
    // Not awaited: a JSON response is buffered whole, so it has no headers
    // until the stub ends, and the stub never ends.
    const pending = fetch(`${base}/api/bots`, { headers, signal: abort.signal }).catch(() => {});
    await reached;
    abort.abort();
    await closed;
    await pending;
  }, 20_000);

  it("ends a stream whose event never terminates, rather than buffering it", async () => {
    const OVER_CEILING = MAX_SSE_EVENT_BYTES + 512 * 1024;
    const base = await stand(createServer((_req, res) => {
      res.on("error", () => {});
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: ");
      const blob = "x".repeat(64 * 1024);
      let sent = 0;
      const pump = () => {
        while (sent < OVER_CEILING) {
          sent += blob.length;
          if (!res.write(blob)) return void res.once("drain", pump);
        }
      };
      pump();
    }));
    const res = await fetch(`${base}/api/events`, { headers });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  }, 20_000);
});
