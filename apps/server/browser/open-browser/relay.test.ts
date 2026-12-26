import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vite-plus/test";
import WebSocket from "ws";

import { purchaseGate } from "../../purchase-gate.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { botAddress, endRelay, openBrowsers, saveAddress } from "./address.ts";
import { createDeviceBrowser } from "./device-browser.ts";
import { NativeMessages } from "./native-messages.ts";
import { seeTabsOrSayWhyNot } from "./tab-addresses.ts";

const RELAY = fileURLToPath(new URL("./relay.ts", import.meta.url));
const BUILD = "a1b2c3";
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

const startRelay = (folder: string) => spawn(process.execPath, [RELAY], { env: { ...process.env, BROWSER_RELAY_DIR: folder, BROWSER_EXTENSION_BUILD: BUILD }, stdio: ["pipe", "pipe", "inherit"] });
const hello = (build: string) => ({ hello: { browser: "chrome", instance: "profile1", build, userAgent: "Mozilla/5.0 Chrome/159.0.0.0" } });

const answerAboutTabs = async ({ method, params, bot }: Command): Promise<object> =>
  method === "Target.getTargets" ? { targetInfos: [{ targetId: `tab of ${bot}`, type: "page" }] }
    : method === "Target.attachToTarget" ? { sessionId: params.targetId } : {};

/** The person's browser with one open tab of each bot, as its extension answers for it. */
async function openBrowserIn(folder: string, answer = answerAboutTabs) {
  const relay = startRelay(folder);
  const received: Command[] = [], ended: unknown[] = [];
  const extension = new NativeMessages(relay.stdout, relay.stdin, async (message) => {
    if (message.close) ended.push(message.c);
    const command = message.m as Command | undefined;
    if (!command) return;
    received.push(command);
    const said = await answer(command).then((result) => ({ result }), ({ message, code = -32000 }: Error & { code?: number }) => ({ error: { code, message } }));
    extension.send({ to: [message.c], m: { id: command.id, ...said } });
  });
  const close = async () => {
    if (relay.exitCode !== null) return;
    relay.stdin.end();
    await once(relay, "exit");
  };
  cleanups.push(close);
  extension.send(hello(BUILD));
  while (!(await openBrowsers(folder)).length) await sleep(20);
  return { address: (await openBrowsers(folder))[0]!, received, ended, tell: (message: object) => extension.send({ to: [1], m: message }), close };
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
  return { call, events, socket };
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

it("lets a page do what the bots' tools need, and nothing that reaches the person's cookies or storage", async () => {
  const { address, received } = await openBrowserIn(folderForAddresses());
  const { call } = await connect(botAddress(address, PAINTER));
  const { sessionId } = (await call("Target.attachToTarget", { targetId: "tab of bot-1" })).result as { sessionId: string };

  expect((await call("Page.navigate", { url: "https://example.com/" }, sessionId)).error).toBeUndefined();
  for (const method of ["Network.getCookies", "Network.setCookie", "Network.setCookies", "Network.deleteCookies", "Network.getAllCookies", "Storage.clearDataForOrigin", "Storage.getCookies", "Page.setDownloadBehavior", "Target.getTargets", "Browser.close"]) {
    expect((await call(method, {}, sessionId)).error?.message).toBe(`${method} is not available in the person's browser`);
  }
  expect(received.map(({ method }) => method).filter((method) => /^(Network|Storage|Browser|Page)/.test(method))).toEqual(["Page.navigate"]);
});

it("opens web addresses only", async () => {
  const { address, received } = await openBrowserIn(folderForAddresses());
  const { call } = await connect(botAddress(address, PAINTER));
  const { sessionId } = (await call("Target.attachToTarget", { targetId: "tab of bot-1" })).result as { sessionId: string };
  const open = async (url: string) => [await call("Target.createTarget", { url }), await call("Page.navigate", { url }, sessionId)].map(({ error }) => error?.message);

  for (const url of ["https://example.com/", "http://localhost:3000/", "about:blank"]) expect(await open(url), url).toEqual([undefined, undefined]);
  received.length = 0;
  for (const url of ["file:///C:/Users/", "chrome://settings/", "view-source:https://example.com/", "data:text/html,hello", "javascript:1", "example.com"]) {
    expect(await open(url), url).toEqual(Array(2).fill("In the person's browser you can open web addresses only: http and https."));
  }
  expect(received).toEqual([]);
});

it("ends a connection that sends something else than commands, and only that one", async () => {
  const { address } = await openBrowserIn(folderForAddresses());
  const [broken, other] = [await connect(botAddress(address, PAINTER)), await connect(botAddress(address, WRITER))];

  for (const nonsense of ["not json", "null", "{}"]) {
    const { socket } = await connect(botAddress(address, PAINTER));
    socket.send(nonsense);
    await once(socket, "close");
  }
  for (const { call } of [broken, other]) expect((await call("Browser.getVersion")).result).toMatchObject({ product: "Chrome/159.0.0.0" });
});

it("ends all of a bot's connections when one of them closes the browser, and no other bot's", async () => {
  const { address } = await openBrowserIn(folderForAddresses());
  const [engine, watch, other] = [await connect(botAddress(address, PAINTER)), await connect(botAddress(address, PAINTER)), await connect(botAddress(address, WRITER))];
  const ended = [engine, watch].map(({ socket }) => once(socket, "close"));

  void watch.call("Browser.close");
  await Promise.all(ended);
  expect((await other.call("Browser.getVersion")).result).toMatchObject({ product: "Chrome/159.0.0.0" });
});

it("ends a bot's connection when the person stops the bot in their browser", async () => {
  const { address, tell } = await openBrowserIn(folderForAddresses());
  const { call, events, socket } = await connect(botAddress(address, PAINTER));
  const { sessionId } = (await call("Target.attachToTarget", { targetId: "tab of bot-1" })).result as { sessionId: string };
  const ended = once(socket, "close");

  tell({ method: "Tako.stopped", params: {} });
  tell({ method: "Target.detachedFromTarget", params: { sessionId, reason: "canceled_by_user" } });
  await ended;
  expect(events).toEqual([{ method: "Tako.stopped", params: {} }]);
});

it("attaches a bot's tabs, open ones and new ones, to a connection that asks for it", async () => {
  const { address, tell } = await openBrowserIn(folderForAddresses());
  const { call, events } = await connect(botAddress(address, PAINTER));

  await call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  tell({ method: "Target.targetCreated", params: { targetInfo: { targetId: "new tab", type: "page" } }, bot: PAINTER.id });
  tell({ method: "Target.targetCreated", params: { targetInfo: { targetId: "other", type: "page" } }, bot: WRITER.id });
  const attached = () => events.flatMap((event) => (event as { method: string }).method === "Target.attachedToTarget" ? [(event as { params: { sessionId: string } }).params.sessionId] : []);
  await expect.poll(attached).toEqual(["tab of bot-1", "new tab"]);
});

async function photographedTab() {
  let screencast: Command["params"] | undefined;
  let answerPhoto = () => {};
  const photo = new Promise<object>((resolve) => { answerPhoto = () => resolve({ data: "photo" }); });
  const { address } = await openBrowserIn(folderForAddresses(), async (command) => {
    const { method, params } = command;
    if (method === "Page.startScreencast") {
      if (screencast) throw new Error("Screencast is already active");
      screencast = params;
    }
    if (method === "Page.stopScreencast") screencast = undefined;
    return method === "Page.captureScreenshot" ? photo : answerAboutTabs(command);
  });
  const { call } = await connect(botAddress(address, PAINTER));
  const { sessionId } = (await call("Target.attachToTarget", { targetId: "tab of bot-1" })).result as { sessionId: string };
  return { ask: (method: string, params = {}) => call(method, params, sessionId), answerPhoto, screencast: () => screencast };
}

it("shows a view the bot's tab while a photo of it is still unanswered, and after it", async () => {
  const { ask, answerPhoto, screencast } = await photographedTab();
  const photo = ask("Page.captureScreenshot");
  expect((await ask("Page.startScreencast", { quality: 80 })).error).toBeUndefined();
  expect(screencast()).toEqual({ quality: 80 });
  answerPhoto();
  expect((await photo).result).toEqual({ data: "photo" });
  expect(screencast()).toEqual({ quality: 80 });
});

it("lets a photo have its frame when the view of the tab closes meanwhile", async () => {
  const { ask, answerPhoto, screencast } = await photographedTab();
  await ask("Page.startScreencast", { quality: 80 });
  const photo = ask("Page.captureScreenshot");
  await ask("Page.stopScreencast");
  expect(screencast()).toBeDefined();
  answerPhoto();
  expect((await photo).result).toEqual({ data: "photo" });
  expect(screencast()).toBeUndefined();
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
  expect(await openBrowsers(folder)).toEqual([]);

  const again = await openBrowserIn(folder);
  expect(botAddress(again.address, PAINTER)).toBe(botAddress(first.address, PAINTER));
});

it("is not taken for open after a crash, when another program has its relay's old process number", async () => {
  const folder = folderForAddresses();
  const { address, close } = await openBrowserIn(folder);
  await close();
  saveAddress(folder, { ...address, pid: process.pid });
  expect(await openBrowsers(folder)).toEqual([]);
});

it("is not taken for open when another program answers on its port, which never gets its secret", async () => {
  const folder = folderForAddresses();
  const heard: string[] = [];
  const other = createServer((request, response) => {
    heard.push(JSON.stringify([request.url, request.headers]));
    response.end("hello");
  }).listen(0, "127.0.0.1");
  cleanups.push(() => { other.closeAllConnections(); other.close(); });
  await once(other, "listening");
  const address = { browser: "chrome", instance: "one", port: (other.address() as AddressInfo).port, secret: "a".repeat(64), pid: process.pid };
  saveAddress(folder, address);
  expect(await openBrowsers(folder)).toEqual([]);
  await endRelay(address);
  expect(heard).toHaveLength(2);
  expect(heard.join()).not.toContain(address.secret);
});

it("has an extension of another version of the app reload itself, and takes no bot for it", async () => {
  const folder = folderForAddresses();
  const relay = startRelay(folder);
  cleanups.push(() => relay.kill());
  const told: unknown[] = [];
  const extension = new NativeMessages(relay.stdout, relay.stdin, (message) => told.push(message));
  extension.send(hello("an older one"));
  await expect.poll(() => told).toEqual([{ reload: true }]);
  expect(await openBrowsers(folder)).toEqual([]);
});

it("ends when the app says so, and for nobody without the key", async () => {
  const folder = folderForAddresses();
  const { address } = await openBrowserIn(folder);
  await endRelay({ ...address, secret: "0".repeat(64) });
  expect(await openBrowsers(folder)).toHaveLength(1);
  await endRelay(address);
  await expect.poll(() => openBrowsers(folder)).toEqual([]);
});

const SHOP = "https://shop.example/kettle", CHECKOUT = "https://shop.example/checkout";

async function purchaseCheckAfterLooking(folder: string, lastSeenAt: string) {
  const { setupFor, call } = createDeviceBrowser({
    dataDir: folder, takosAddresses: () => ({ ports: [], hosts: [] }), remember() {},
    personsBrowser: { connected: async () => (await openBrowsers(folder))[0] ?? null, setUp: () => Promise.reject(new Error("not asked for")) },
  });
  const session = randomUUID();
  purchaseGate.observe(session, { content: [{ type: "text", text: lastSeenAt }] });
  const unread = await seeTabsOrSayWhyNot(session, {
    async call(tool, args, signal) {
      await setupFor(PAINTER.id, tool, { open: () => { throw new Error("not asked for"); }, defaultBrowser: async () => null });
      return call({ bot: { ...PAINTER, color: "#c4a1ff" }, chat: PAINTER.id, turn: "turn-1" }, tool, args, signal, async () => {});
    },
  }, new AbortController().signal);
  return { unread, atCheckout: purchaseGate.atCheckout(session) };
}

const tabsAt = (...addresses: unknown[]) => async ({ method }: Command) => method === "Target.getTargets" ? { targetInfos: addresses.map((at, i) => ({ targetId: `tab ${i}`, type: "page", addresses: at })) } : {};

it("tells the purchase check where a bot's tabs are now, attaches to none of them and leaves the browser", async () => {
  const folder = folderForAddresses();
  const { received, ended } = await openBrowserIn(folder, tabsAt([SHOP], [SHOP, CHECKOUT]));
  expect(await purchaseCheckAfterLooking(folder, SHOP)).toEqual({ unread: null, atCheckout: true });
  expect(received.map(({ method }) => method)).toEqual(["Target.getTargets"]);
  await expect.poll(() => ended).toEqual([1]);
});

it.each([
  ["the extension fails", () => Promise.reject(new Error("The browser opened a tab that never became ready."))],
  ["the extension names no address", tabsAt(undefined)],
  ["a tab has none to give", tabsAt([SHOP], null)],
])("says that the address couldn't be read, not that it is no checkout, when %s", async (_why, answer) => {
  const folder = folderForAddresses();
  await openBrowserIn(folder, answer);
  expect(await purchaseCheckAfterLooking(folder, SHOP)).toEqual({ unread: "The address of the page in your browser couldn't be read, so nothing ran. Try again.", atCheckout: false });
});

it.each([
  ["the bot has no tab left", async (folder: string) => { await openBrowserIn(folder, tabsAt()); }],
  ["the person turned Tako off in the browser", async (folder: string) => { await openBrowserIn(folder, () => Promise.reject(Object.assign(new Error("The person turned Tako off in this browser."), { code: -32011 }))); }],
  ["the browser is closed", async (folder: string) => { await (await openBrowserIn(folder)).close(); }],
  ["the browser crashed and another program has its process id", async (folder: string) => {
    const { address, close } = await openBrowserIn(folder);
    await close();
    saveAddress(folder, { ...address, pid: process.pid });
  }],
])("leaves the purchase check with the page the bot last saw when %s", async (_why, prepare) => {
  const folder = folderForAddresses();
  await prepare(folder);
  expect(await purchaseCheckAfterLooking(folder, SHOP)).toEqual({ unread: null, atCheckout: false });
  expect(await purchaseCheckAfterLooking(folder, CHECKOUT)).toEqual({ unread: null, atCheckout: true });
});
