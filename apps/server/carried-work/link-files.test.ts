import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import type { RawHandler } from "../device-link/link.ts";
import { createLinkFiles, type LinkFiles } from "./link-files.ts";

let folder: string, server: Server, files: LinkFiles, caller: string, cutAfter: number;
const sent = () => join(folder, "sent"), arrived = () => join(folder, "arrived");

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "link-files-"));
  caller = "laptop";
  cutAfter = Infinity;
  let handler: RawHandler;
  server = createServer((req, res) => {
    let written = 0;
    const write = res.write.bind(res);
    res.write = ((chunk: Buffer, ...rest: []) => {
      written += chunk.length;
      if (written > cutAfter) { res.destroy(); return false; }
      return write(chunk, ...rest);
    }) as typeof res.write;
    handler(req, res, { id: caller, address: "", ownAddress: "" });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  files = createLinkFiles({
    handleRawRequest: (_name, given) => { handler = given; },
    rawRequest: (_device, _name, { headers, body }) => new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method: "POST", headers }, resolve);
      req.on("error", reject);
      body!.pipe(req);
    }),
  });
  writeFileSync(sent(), Buffer.alloc(3_000_000, "work"));
});
afterEach(async () => {
  await new Promise((resolve) => { server.close(resolve); });
  rmSync(folder, { recursive: true, force: true });
});

it("brings a file whole", async () => {
  await files.whileOffered("laptop", sent(), (file) => files.bring("desktop", file, arrived()));
  expect(readFileSync(arrived()).equals(readFileSync(sent()))).toBe(true);
});

it("leaves no half file when the connection breaks", async () => {
  cutAfter = 1_000_000;
  await expect(files.whileOffered("laptop", sent(), (file) => files.bring("desktop", file, arrived()))).rejects.toThrow("connection broke");
  expect(existsSync(arrived())).toBe(false);
});

it("gives a file only to the computer it is for, and only while it is offered", async () => {
  let offer = "";
  caller = "someone-else";
  await expect(files.whileOffered("laptop", sent(), (file) => { offer = file; return files.bring("desktop", file, arrived()); })).rejects.toThrow("could not be fetched");
  caller = "laptop";
  await expect(files.bring("desktop", offer, arrived())).rejects.toThrow("could not be fetched");
});
