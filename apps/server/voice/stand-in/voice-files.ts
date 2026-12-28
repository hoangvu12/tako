import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import type { ModelFile } from "../../local-voice/models.ts";

const BYTES = 200_000;
const contentsOf = (path: string): Buffer => Buffer.alloc(BYTES, createHash("sha256").update(path).digest());

export const servedAsStandIn = (path: string, from: string): Pick<ModelFile, "url" | "bytes" | "sha256" | "keepFromArchive" | "unzipsTo"> =>
  ({ url: `${from}/${path}`, bytes: BYTES, sha256: createHash("sha256").update(contentsOf(path)).digest("hex"), keepFromArchive: undefined, unzipsTo: undefined });

export async function startVoiceFilesStandIn() {
  const asked: string[] = [], waiting = new Set<() => void>();
  let isHeld = false;
  const server = createServer((req, res) => {
    const path = req.url!.slice(1), from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0), rest = contentsOf(path).subarray(from);
    asked.push(path);
    res.writeHead(from ? 206 : 200, { "content-length": rest.length, ...(from ? { "content-range": `bytes ${from}-${BYTES - 1}/${BYTES}` } : {}) });
    if (!isHeld) return void res.end(rest);
    res.write(rest.subarray(0, rest.length / 2));
    waiting.add(() => res.end(rest.subarray(rest.length / 2)));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    asked,
    env: { TAKO_TEST_VOICE_FILES: `http://127.0.0.1:${(server.address() as AddressInfo).port}` },
    holdHalfWay: () => { isHeld = true; },
    letGo: () => {
      isHeld = false;
      for (const finish of waiting) finish();
      waiting.clear();
    },
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
