import { createServer, type IncomingHttpHeaders } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { createProxyHandler } from "../src/proxy.ts";
import { testServers } from "./servers.ts";

let base = "";
const seen: Array<{ url: string; headers: IncomingHttpHeaders; body: string }> = [];

const { listen, close } = testServers();
afterAll(close);

beforeAll(async () => {
  const receiver = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      seen.push({ url: req.url ?? "", headers: req.headers, body });
      res.writeHead(202, { "content-type": "application/json" });
      res.end(JSON.stringify({ accepted: true }));
    });
  });
  const webhookPort = await listen(receiver);
  const companion = createServer(createProxyHandler({
    harnessPort: 1,
    webhookPort,
    authenticate: () => null,
    redeem: () => ({ error: "no" }),
    serverName: () => "test",
  }));
  base = `http://127.0.0.1:${await listen(companion)}`;
});

describe("automation addresses through the companion", () => {
  it("passes a POST to /hooks/ to the webhook receiver with its body and delivery headers only", async () => {
    const response = await fetch(`${base}/hooks/wh_abc/whsec_xyz`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "d1", "x-tako-companion-device": "spoofed", cookie: "a=b" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: true });
    const last = seen.at(-1)!;
    expect(last.url).toBe("/hooks/wh_abc/whsec_xyz");
    expect(last.body).toBe('{"hello":"world"}');
    expect(last.headers["idempotency-key"]).toBe("d1");
    expect(last.headers["x-tako-companion-device"]).toBeUndefined();
    expect(last.headers.cookie).toBeUndefined();
  });

  it("leaves every other path and method to the paired-device rules", async () => {
    const count = seen.length;
    expect((await fetch(`${base}/hooks/wh_abc/whsec_xyz`)).status).not.toBe(202);
    expect((await fetch(`${base}/api/bots`, { method: "POST", body: "{}" })).status).toBe(401);
    expect(seen.length).toBe(count);
  });
});
