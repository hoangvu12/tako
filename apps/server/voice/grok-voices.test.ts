import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vite-plus/test";

import { createXai } from "./xai.ts";

let stop = () => {};
afterEach(() => stop());

async function voicesWhenOwnOnesAnswer(status: number): Promise<string[]> {
  const server = createServer((request, response) => {
    const isOwn = request.url === "/custom-voices";
    response.writeHead(isOwn ? status : 200, { "content-type": "application/json" });
    response.end(JSON.stringify({ voices: [isOwn ? { voice_id: "mine", name: "My own" } : { voice_id: "eve", name: "Eve" }] }));
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  stop = () => { server.close(); server.closeAllConnections(); };
  const { port } = server.address() as AddressInfo;
  return (await createXai({ apiUrl: `http://127.0.0.1:${port}` }).voices("key", AbortSignal.timeout(5_000))).map(({ id }) => id);
}

it("does not call a list whole while the person's own voices can't be read for a moment, so a call keeps the voice that was picked", async () => {
  expect(await voicesWhenOwnOnesAnswer(200)).toEqual(["mine", "eve"]);
  stop();
  await expect(voicesWhenOwnOnesAnswer(503)).rejects.toThrow("HTTP 503");
});

it("lists the shared voices for a key that may not see the person's own", async () => {
  expect(await voicesWhenOwnOnesAnswer(403)).toEqual(["eve"]);
});
