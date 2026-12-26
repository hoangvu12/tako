import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { afterEach, expect, it } from "vite-plus/test";

import { keepCallSocketOpen } from "./call-socket";

let server: WebSocketServer;
let joins = 0;
afterEach(() => new Promise<void>((resolve) => { for (const client of server.clients) client.terminate(); server.close(() => resolve()); }));

async function onCall() {
  joins = 0;
  server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  server.on("connection", () => { joins += 1; });
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  return keepCallSocketOpen(() => new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.onopen = () => resolve(socket);
    socket.onerror = () => reject(new Error("refused"));
  }));
}
const here = () => expect.poll(() => [...server.clients].filter(({ readyState }) => readyState === WebSocket.OPEN).length, { timeout: 5_000 });

it("comes back to the call when its socket is lost, and stays away once it left", async () => {
  const page = await onCall();
  await here().toBe(1);
  for (const client of server.clients) client.terminate();
  await here().toBe(0);
  await here().toBe(1);
  page.leave();
  await here().toBe(0);
  const before = joins;
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  expect(joins).toBe(before);
});

it("does not stay when it left before the socket opened", async () => {
  const page = await onCall();
  page.leave();
  await expect.poll(() => joins).toBe(1);
  await here().toBe(0);
});

it("tells the call it pauses as it leaves", async () => {
  const page = await onCall();
  const told: string[] = [];
  await here().toBe(1);
  for (const client of server.clients) client.on("message", (data) => told.push(String(data)));
  page.leave({ type: "pause" });
  await here().toBe(0);
  expect(told).toEqual(['{"type":"pause"}']);
});
