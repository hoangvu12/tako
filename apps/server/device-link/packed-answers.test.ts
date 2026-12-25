import { request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from "node:http";
import { buffer, json } from "node:stream/consumers";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { linkDevices, type LinkedDevice } from "../testing/linked-devices.ts";
import { linkRoute } from "./route.ts";

const LIST = { bots: Array.from({ length: 200 }, (_, index) => ({ id: `bot-${index}`, name: `Tàu ngầm ${index} 😀` })) };
const list = linkRoute("list", z.object({}), z.object({ bots: z.array(z.object({ id: z.string(), name: z.string() })) }));
const accepted = linkRoute("accepted", z.object({}), z.object({ encoding: z.string().nullable() }));

let caller: LinkedDevice;
let answerer: LinkedDevice;
let close: () => Promise<void>;

beforeAll(async () => {
  const linked = await linkDevices(["caller", "answerer"], () => null);
  [caller, answerer] = linked.devices as [LinkedDevice, LinkedDevice];
  close = linked.close;
  answerer.link.handle(list, async () => LIST);
  answerer.link.handleRawRequest(accepted.name, (req, res) => {
    req.resume();
    res.end(JSON.stringify({ encoding: req.headers["accept-encoding"] ?? null }));
  });
  await vi.waitFor(() => expect(caller.link.devices().filter((device) => device.online)).toHaveLength(2), { timeout: 20_000, interval: 50 });
}, 40_000);
afterAll(() => close?.());

const askDirectly = (headers: OutgoingHttpHeaders) => new Promise<{ headers: IncomingHttpHeaders; bytes: Buffer }>((resolve, reject) => {
  const req = request({ ...answerer.address, path: `/link/${list.name}`, method: "POST", localAddress: caller.address.host, headers: { "x-tako-device": caller.link.id, ...headers } }, (res) => {
    buffer(res).then((bytes) => resolve({ headers: res.headers, bytes }), reject);
  });
  req.on("error", reject);
  req.end("{}");
});

it("packs a large answer for a device that asks, and sends it plain to one that does not", async () => {
  const packed = await askDirectly({ "accept-encoding": "gzip" });
  expect(packed.headers["content-encoding"]).toBe("gzip");
  expect(JSON.parse(gunzipSync(packed.bytes).toString("utf8"))).toEqual(LIST);

  const plain = await askDirectly({});
  expect(plain.headers["content-encoding"]).toBeUndefined();
  expect(JSON.parse(plain.bytes.toString("utf8"))).toEqual(LIST);
});

it("asks for packed answers in a call and gets the same data, and never asks on a raw route", async () => {
  expect(await caller.link.call(answerer.link.id, accepted, {})).toEqual({ encoding: "gzip" });
  expect(await caller.link.call(answerer.link.id, list, {})).toEqual(LIST);
  expect(await json(await caller.link.rawRequest(answerer.link.id, accepted.name, { headers: {} }))).toEqual({ encoding: null });
});

it.each([
  ["is not gzip", Buffer.from(JSON.stringify(LIST))],
  ["is cut short", gzipSync(JSON.stringify(LIST)).subarray(0, 200)],
])("refuses an answer marked gzip that %s, as it refuses any unreadable answer", async (_what, bytes) => {
  const broken = linkRoute("broken", list.input, list.output);
  answerer.link.handleRawRequest(broken.name, (req, res) => {
    req.resume();
    res.writeHead(200, { "content-encoding": "gzip" }).end(bytes);
  });
  await expect(caller.link.call(answerer.link.id, broken, {})).rejects.toMatchObject({ status: 502 });
});
