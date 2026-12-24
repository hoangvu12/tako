import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createDesktopCommands } from "../../../desktop/desktop-commands.mjs";
import { newSecret, openBrowsers, saveAddress } from "../../browser/open-browser/address.ts";
import { createDeviceBrowser } from "../../browser/open-browser/device-browser.ts";
import { createDesktopApp, type ParentPort } from "../../desktop-app.ts";
import { computerApp } from "./computer-app.ts";
import { startDeviceControl, type DeviceBrowser } from "./device-control.ts";

const BOT = { id: "ada", name: "Ada", color: "#c4a1ff" };
const OPEN = { bot: BOT, chat: "letters", turn: "turn-1", tool: "agent_browser_open", arguments: { url: "https://example.com" } };
const done = { content: [{ type: "text" as const, text: "done" }], isError: false };
const { signal } = new AbortController();

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "device-browser-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

/** As the app does it, one call at a time has the real mouse and keyboard. */
function appThatShowsBots(told: unknown[]) {
  let desk = Promise.resolve();
  let leaveDesk = () => {};
  const commands = createDesktopCommands({ isCurrent: () => true });
  commands.add("computer-use/state", () => ({ unavailable: null }));
  commands.add("computer-use/begin", async ({ chat, real }) => {
    if (real) {
      const isFree = desk;
      let leave = () => {};
      desk = new Promise((resolve) => { leave = resolve; });
      await isFree;
      leaveDesk = leave;
    }
    told.push({ begin: chat, real });
    return "go";
  });
  commands.add("computer-use/end", () => { told.push("end"); leaveDesk(); });
  commands.add("computer-use/done", ({ chat }) => { told.push({ done: chat }); });
  const heard: Array<Parameters<ParentPort["on"]>[1]> = [];
  const server = { postMessage: (data: object) => { for (const listener of heard) listener({ data }); } };
  return computerApp(createDesktopApp({ port: { on: (_event, listener) => { heard.push(listener); }, postMessage: (message) => { commands.receive(server, message); } }, deviceName: () => "this computer" }));
}

function device(call: DeviceBrowser["call"] | null, setupFor: DeviceBrowser["setupFor"] = async () => null) {
  const told: unknown[] = [];
  let cancelDebugging: (chats: string[]) => void = () => {};
  const control = startDeviceControl({
    link: { id: "pc", devices: () => [], call: () => Promise.reject(new Error("only this device")), handle() {}, rawRequest: () => Promise.reject(new Error("only this device")), handleRawRequest() {} },
    app: appThatShowsBots(told),
    agentDesktop: { command: "agent-desktop", args: [], env: {} },
    browser: call && { setupFor, call, done: async (chat) => { told.push({ tabsClosed: chat }); }, onStopped: (listener) => { cancelDebugging = listener; } },
    dataDir,
  });
  return { control, told, cancelDebugging: (chats: string[]) => cancelDebugging(chats) };
}

describe("a call in the browser the person has open", () => {
  it("runs once the person allowed it, shown by the app, and lets go at the end of the turn", async () => {
    const calls: unknown[] = [];
    const { control, told } = device(async ({ bot, chat, turn }, tool, args) => { calls.push({ bot: bot.id, chat, turn, tool, args }); return done; });
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: "ask" });
    expect([calls, told]).toEqual([[], []]);
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    expect(await control.call("pc", OPEN, signal)).toEqual(done);
    expect(calls).toEqual([{ bot: "ada", chat: "letters", turn: "turn-1", tool: "agent_browser_open", args: { url: "https://example.com" } }]);
    expect(told).toEqual([{ begin: "letters", real: false }, "end"]);
    control.turnOver("pc", OPEN);
    await expect.poll(() => told.slice(2)).toEqual([{ tabsClosed: "letters" }, { done: "letters" }]);
  });

  it("stops when the person cancels the debugging in the browser, and is asked again in the next turn", async () => {
    let began = () => {};
    const running = new Promise<void>((resolve) => { began = resolve; });
    const { control, told, cancelDebugging } = device((_turn, _tool, _args, stop) => new Promise((_resolve, reject) => {
      stop.addEventListener("abort", () => reject(stop.reason));
      began();
    }));
    await control.allow("pc", BOT.id, OPEN.chat, "always");
    const call = control.call("pc", OPEN, signal);
    await running;
    cancelDebugging(["letters"]);
    expect(await call).toMatchObject({ isError: true, cut: "stopped", content: [{ text: expect.stringContaining("The person stopped you on this computer") }] });
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: "stopped" });
    expect(await control.call("pc", { ...OPEN, turn: "turn-2" }, signal)).toEqual({ refused: "ask" });
    await expect.poll(() => told).toEqual([{ begin: "letters", real: false }, { tabsClosed: "letters" }, "end", { done: "letters" }]);
  });

  it("is where the bot's restart_browser goes too", async () => {
    const { control } = device(async (_turn, tool) => ({ content: [{ type: "text", text: tool }], isError: false }));
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    expect(await control.call("pc", { ...OPEN, tool: "restart_browser", arguments: {} }, signal)).toMatchObject({ content: [{ text: "restart_browser" }] });
  });

  it("can't be used on a device without one", async () => {
    const { control } = device(null);
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: "unsupported" });
  });
});

describe("the extension's setup before a call", () => {
  const addresses = () => join(dataDir, "addresses");
  const said = (answer: object) => (answer as { content: Array<{ text: string }> }).content[0]!.text;

  function deviceThatSetsUp(add: (signal: AbortSignal) => Promise<unknown>) {
    const connected = async () => openBrowsers(addresses())[0] ?? null;
    const setUp = async (signal: AbortSignal) => { await add(signal); return (await connected())!; };
    const { setupFor, done: turnOver } = createDeviceBrowser({ dataDir, personsBrowser: { connected, setUp } });
    const real = device(async ({ chat }) => ({ content: [{ type: "text", text: `worked for ${chat}` }], isError: false }), setupFor);
    return { ...real, turnOver };
  }
  const browserConnects = () => {
    mkdirSync(addresses(), { recursive: true });
    saveAddress(addresses(), { browser: "chrome", instance: "p1", port: 1, secret: newSecret(), pid: process.pid });
  };

  it("is a step of its own with the real mouse and keyboard, once for two bots that need it together", async () => {
    let times = 0;
    const { control, told } = deviceThatSetsUp(async () => { times++; browserConnects(); });
    for (const chat of ["letters", "bills"]) await control.allow("pc", BOT.id, chat, "chat");
    const answers = await Promise.all(["letters", "bills"].map((chat) => control.call("pc", { ...OPEN, chat }, signal)));
    expect(answers.map(said)).toEqual(["worked for letters", "worked for bills"]);
    expect(times).toBe(1);
    expect(told.slice(0, 2)).toEqual([{ begin: "letters", real: true }, "end"]);
    await control.call("pc", OPEN, signal);
    expect(told.at(-2)).toEqual({ begin: "letters", real: false });
  });

  it("isn't needed for a call that opens nothing", async () => {
    const { control, told } = deviceThatSetsUp(() => Promise.reject(new Error("not asked for")));
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    await control.call("pc", { ...OPEN, tool: "agent_browser_get_title", arguments: {} }, signal);
    expect(told).toEqual([{ begin: "letters", real: false }, "end"]);
  });

  it("isn't needed to go on in a later turn with a tab that is still open", async () => {
    browserConnects();
    const connected = async () => openBrowsers(addresses())[0] ?? null;
    const { setupFor, call } = createDeviceBrowser({ dataDir, personsBrowser: { connected, setUp: () => Promise.reject(new Error("not asked for")) } });
    const { control } = device(call, setupFor);
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    const title = await control.call("pc", { ...OPEN, tool: "agent_browser_get_title", arguments: {} }, signal);
    expect(said(title)).not.toContain("You have no tab open in the person's browser");
  });

  it("tells every bot that waited for it why it failed, and is tried again in the next turn only", async () => {
    let times = 0;
    const { control, turnOver } = deviceThatSetsUp(async () => { times++; throw new Error("Chrome isn't installed."); });
    for (const chat of ["letters", "bills"]) await control.allow("pc", BOT.id, chat, "chat");
    const answers = await Promise.all(["letters", "bills"].map((chat) => control.call("pc", { ...OPEN, chat }, signal)));
    expect(answers.map(said)).toEqual(["Chrome isn't installed.", "Chrome isn't installed."]);
    expect(times).toBe(1);
    await control.call("pc", OPEN, signal);
    expect(times).toBe(1);
    await turnOver(OPEN.chat);
    await control.call("pc", { ...OPEN, turn: "turn-2" }, signal);
    expect(times).toBe(2);
  });

  it("ends at the person's Stop, and nothing runs after it", async () => {
    let began = () => {};
    const running = new Promise<void>((resolve) => { began = resolve; });
    const { control, cancelDebugging } = deviceThatSetsUp((stop) => new Promise((_resolve, reject) => {
      stop.addEventListener("abort", () => reject(stop.reason));
      began();
    }));
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    const call = control.call("pc", OPEN, signal);
    await running;
    cancelDebugging(["letters"]);
    expect(said(await call)).toContain("The person stopped you on this computer");
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: "stopped" });
  });
});
