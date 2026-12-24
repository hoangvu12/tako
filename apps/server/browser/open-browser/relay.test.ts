import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vite-plus/test";
import WebSocket from "ws";

import { removeTempDir } from "../../testing/cleanup.ts";
import { botAddress, openBrowsers } from "./address.ts";
import { NativeMessages } from "./native-messages.ts";

const RELAY = fileURLToPath(new URL("./relay.ts", import.meta.url));
const PAINTER = { id: "bot-1", name: "Painter / 1" };
const WRITER = { id: "bot-2", name: "Writer" };

interface Command { id: number; method: string; params: Record<string, unknown>; bot: string }

const cleanups: Array<() => unknown> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function folderForAddresses(): string {
  const folder = mkdtempSync(join(tmpdir(), "open-browser-"));
  cleanups.push(() => removeTempDir(folder));
  return folder;
}

/** The person's browser with one open tab of each bot, as its extension answers for it. */
async function openBrowserIn(folder: string) {
  const relay = spawn(process.execPath, [RELAY], { env: { ...process.env, BROWSER_RELAY_DIR: folder }, stdio: ["pipe", "pipe", "inherit"] });
  const received: Command[] = [];
  const extension = new NativeMessages(relay.stdout, relay.stdin, (message) => {
    const command = message.m as Command | undefined;
    if (!command) return;
    received.push(command);
    const result = command.method === "Target.getTargets" ? { targetInfos: [{ targetId: `tab of ${command.bot}`, type: "page" }] }
      : command.method === "Target.attachToTarget" ? { sessionId: command.params.targetId } : {};
    extension.send({ c: message.c, m: { id: command.id, result } });
  });
  const close = async () => {
    if (relay.exitCode !== null) return;
    relay.stdin.end();
    await once(relay, "exit");
  };
  cleanups.push(close);
  extension.send({ hello: { browser: "chrome", instance: "profile1", userAgent: "Mozilla/5.0 Chrome/159.0.0.0" } });
  while (!openBrowsers(folder).length) await sleep(20);
  return { address: openBrowsers(folder)[0]!, received, tell: (message: object) => extension.send({ c: 1, m: message }), close };
}

async function connect(address: string) {
  const socket = new WebSocket(address);
  cleanups.push(() => socket.close());
  await once(socket, "open");
  const events: unknown[] = [];
  const waiting = new Map<number, (answer: { result?: unknown; error?: { message: string } }) => void>();
  socket.on("message", (data) => {
    const message = JSON.parse(String(data));
    if (message.id) waiting.get(message.id)!(message);
    else events.push(message);
  });
  let id = 0;
  const call = (method: string, params: object = {}, sessionId?: string) => new Promise<{ result?: unknown; error?: { message: string } }>((resolve) => {
    waiting.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return { call, events };
}

async function refused(address: string, options: WebSocket.ClientOptions = {}): Promise<number | undefined> {
  const socket = new WebSocket(address, options);
  const [, response] = await once(socket, "unexpected-response");
  return response.statusCode;
}

it("shows a bot its own tabs only", async () => {
  const { address, received, tell } = await openBrowserIn(folderForAddresses());
  const { call, events } = await connect(botAddress(address, PAINTER));

  expect((await call("Target.getTargets")).result).toEqual({ targetInfos: [{ targetId: "tab of bot-1", type: "page" }] });
  expect((await call("Target.attachToTarget", { targetId: "tab of bot-2" })).error?.message).toBe("No target with given id found");
  expect((await call("Target.closeTarget", { targetId: "tab of bot-2" })).error?.message).toBe("No target with given id found");
  expect((await call("Storage.getCookies")).error?.message).toContain("not available in the person's browser");
  expect(received.filter(({ method }) => method !== "Target.getTargets")).toEqual([]);

  tell({ method: "Target.targetCreated", params: { targetInfo: { targetId: "other" } }, bot: WRITER.id });
  tell({ method: "Page.frameNavigated", params: { frame: { url: "https://example.com/" } }, sessionId: "tab of bot-2" });
  tell({ method: "Target.targetCreated", params: { targetInfo: { targetId: "own" } }, bot: PAINTER.id });
  await call("Target.getTargets");
  expect(events).toEqual([{ method: "Target.targetCreated", params: { targetInfo: { targetId: "own" } } }]);
});

it("lets nobody in without the bot's own key, nor any web page", async () => {
  const { address } = await openBrowserIn(folderForAddresses());
  const right = botAddress(address, PAINTER);

  expect(await refused(right.replace(PAINTER.id, WRITER.id))).toBe(403);
  expect(await refused(`ws://127.0.0.1:${address.port}/%zz/%zz/%zz`)).toBe(403);
  expect(await refused(right.replace("127.0.0.1", "localhost"))).toBe(403);
  expect(await refused(right, { origin: "https://example.com" })).toBe(403);
  expect((await (await connect(right)).call("Browser.getVersion")).result).toMatchObject({ product: "Chrome/159.0.0.0" });
});

it("is at the same address when the browser opens again, and at none while it is closed", async () => {
  const folder = folderForAddresses();
  const first = await openBrowserIn(folder);
  await first.close();
  expect(openBrowsers(folder)).toEqual([]);

  const again = await openBrowserIn(folder);
  expect(botAddress(again.address, PAINTER)).toBe(botAddress(first.address, PAINTER));
});
