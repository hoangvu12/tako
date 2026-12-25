import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { readTailnet, statusInReply } from "./tailnet.ts";

const statusOf = (host: string) => ({
  BackendState: "Running",
  Self: { UserID: 1, HostName: host, TailscaleIPs: ["100.64.0.1"], Online: true },
  Peer: { "nodekey:a": { UserID: 1, HostName: "desk", TailscaleIPs: ["100.64.0.2"], Online: true } },
});
const tailnetFrom = (host: string) => ({
  self: { userId: 1, hostName: host, address: "100.64.0.1", online: true },
  peers: [{ userId: 1, hostName: "desk", address: "100.64.0.2", online: true }],
});
const ok = (body: string, header = "") => `HTTP/1.0 200 OK\r\nContent-Type: application/json\r\n${header}\r\n${body}`;
const whole = JSON.stringify(statusOf("service"));
const size = Buffer.byteLength(whole);

let folder: string, program: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "tako-tailnet-"));
  program = join(folder, "tailscale.mjs");
  writeFileSync(program, `console.log(${JSON.stringify(JSON.stringify(statusOf("program")))});\n`, { mode: 0o755 });
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const read = (reply: string) => readTailnet(program, async () => statusInReply(reply));

it.each([
  ["with no length", ok(whole)],
  ["with its length", ok(whole, `Content-Length: ${size}\r\n`)],
])("uses the service's whole answer %s", async (_, reply) => {
  expect(await read(reply)).toEqual(tailnetFrom("service"));
});

it("believes the service when it is signed out", async () => {
  expect(await read(ok(JSON.stringify({ BackendState: "NeedsLogin", Self: null, Peer: null })))).toBeNull();
});

it("believes the service when there are no other devices", async () => {
  expect(await read(ok(JSON.stringify({ ...statusOf("service"), Peer: null })))).toEqual({ ...tailnetFrom("service"), peers: [] });
});

it.each([
  ["shorter than its length", ok(whole, `Content-Length: ${size + 1}\r\n`)],
  ["an empty object", ok("{}")],
  ["without this device", ok(JSON.stringify({ ...statusOf("service"), Self: undefined }))],
  ["without the list of devices", ok(JSON.stringify({ ...statusOf("service"), Peer: undefined }))],
  ["with a broken device in the list", ok(JSON.stringify({ ...statusOf("service"), Peer: { "nodekey:a": null } }))],
])("asks the program when the service's answer is %s", async (_, reply) => {
  expect(await read(reply)).toEqual(tailnetFrom("program"));
});
