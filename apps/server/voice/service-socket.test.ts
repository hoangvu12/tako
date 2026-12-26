import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { expect, it } from "vite-plus/test";

import { openSocket } from "./service-socket.ts";

it("logs the service's reason for refusing a call, without the key or the address it repeats", async () => {
  const key = "sk_0123456789abcdef0123456789abcdef";
  const service = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  service.on("connection", (ws, { url }) => ws.close(1008, `Key ${key} is not valid for ${url}`));
  await new Promise((listening) => service.once("listening", listening));
  const lines: string[] = [];
  try {
    const url = `ws://127.0.0.1:${(service.address() as AddressInfo).port}/live?key=${key}`;
    await expect(openSocket({ url, signal: AbortSignal.timeout(5_000), log: (line) => lines.push(line), line: { onMessage: () => undefined } })).rejects.toMatchObject({ why: "service", message: "closed 1008" });
    expect(lines).toEqual(["refused service closed 1008 Key […] is not valid for […]"]);
  } finally {
    service.close();
  }
});
