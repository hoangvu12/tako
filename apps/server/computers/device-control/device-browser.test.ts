import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { COMPUTER_USE_STOPPED, createDesktopCommands } from "../../../desktop/desktop-commands.mjs";
import { newSecret, openBrowsers, saveAddress } from "../../browser/open-browser/address.ts";
import { createDeviceBrowser } from "../../browser/open-browser/device-browser.ts";
import { TAB_ADDRESSES_TOOL } from "../../browser/open-browser/tab-addresses.ts";
import { createDesktopApp, type ParentPort } from "../../desktop-app.ts";
import { computerApp } from "./computer-app.ts";
import { startDeviceControl, type DeviceBrowser } from "./device-control.ts";

const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
const FAKE_DESKTOP = fileURLToPath(new URL("../../testing/fake-agent-desktop.ts", import.meta.url));
const BOT = { id: "ada", name: "Ada", color: "#c4a1ff" };
const OPEN = { bot: BOT, chat: "letters", turn: "turn-1", tool: "agent_browser_open", arguments: { url: "https://example.com" } };
const done = { content: [{ type: "text" as const, text: "done" }], isError: false };
const takosAddresses = () => ({ ports: [], hosts: [] });
const { signal } = new AbortController();

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "device-browser-")); });
afterEach(() => { rmSync(dataDir, { recursive: true, force: true }); });

/** As the app does it, one call at a time has the real mouse and keyboard, and a Stop is told before the call's end. */
function appThatShowsBots(told: unknown[], stoppedOnBar: string[]) {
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
  commands.add("computer-use/end", () => {
    if (stoppedOnBar.length) server.postMessage({ type: COMPUTER_USE_STOPPED, chats: stoppedOnBar.splice(0), why: "pressed" });
    told.push("end");
    leaveDesk();
  });
  commands.add("computer-use/small-picture", ({ picture }) => ({ jpeg: `small ${picture}` }));
  commands.add("computer-use/done", ({ chat }) => { told.push({ done: chat }); });
  const heard: Array<Parameters<ParentPort["on"]>[1]> = [];
  const server = { postMessage: (data: object) => { for (const listener of heard) listener({ data }); } };
  return computerApp(createDesktopApp({ port: { on: (_event, listener) => { heard.push(listener); }, postMessage: (message) => { commands.receive(server, message); } }, deviceName: () => "this computer" }));
}

function device(call: DeviceBrowser["call"] | null, setupFor: DeviceBrowser["setupFor"] = async () => null, showsSecret = async () => false) {
  const told: unknown[] = [], stoppedOnBar: string[] = [];
  let cancelDebugging: (chats: string[]) => void = () => {};
  const control = startDeviceControl({
    link: { id: "pc", devices: () => [], call: () => Promise.reject(new Error("only this device")), handle() {}, rawRequest: () => Promise.reject(new Error("only this device")), handleRawRequest() {} },
    app: appThatShowsBots(told, stoppedOnBar),
    agentDesktop: { command: process.execPath, args: [FAKE_DESKTOP], env: { ...process.env, HOME: dataDir, USERPROFILE: dataDir } },
    browser: call && { setupFor, call, showsSecret, picture: async (chat) => `page of ${chat}`, done: async (chat, how) => { told.push({ browserLeft: chat, ...how }); }, onStopped: (listener) => { cancelDebugging = listener; } },
    dataDir,
  });
  return { control, told, stoppedOnBar, cancelDebugging: (chats: string[]) => cancelDebugging(chats) };
}

describe("the picture on the chat's card", () => {
  it("shows the page the bot is on, only to the turn that works there, and nothing once the person stopped it", async () => {
    const { control, cancelDebugging } = device(async () => done);
    expect(await control.picture("pc", OPEN)).toBeNull();
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    await control.call("pc", OPEN, signal);
    expect(await control.picture("pc", { ...OPEN, turn: "turn-0" })).toBeNull();
    expect(await control.picture("pc", { ...OPEN, chat: "taxes" })).toBeNull();
    expect(await control.picture("pc", OPEN)).toBe("small page of letters");
    cancelDebugging([OPEN.chat]);
    expect(await control.picture("pc", OPEN)).toBeNull();
  });

  it("shows the whole screen after a step that names no window, from the person's yes until their Stop", async () => {
    const { control, cancelDebugging } = device(async () => done);
    const listWindows = { ...OPEN, tool: "desktop_observe", arguments: { command: "list-windows" } };
    expect(await control.call("pc", listWindows, signal)).toEqual({ refused: "ask" });
    expect(await control.picture("pc", OPEN)).toBeNull();
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    await control.call("pc", listWindows, signal);
    expect(await control.picture("pc", OPEN)).toMatch(/^small ./);
    const asked = readFileSync(join(dataDir, ".agent-desktop", "asked.jsonl"), "utf8").trim().split("\n");
    expect(JSON.parse(asked.at(-1)!)).toEqual({ tool: "desktop_screenshot", arguments: { screen: 0 } });
    await control.call("pc", { ...OPEN, tool: TAB_ADDRESSES_TOOL, arguments: {} }, signal);
    expect(await control.picture("pc", OPEN)).not.toBe("small page of letters");
    cancelDebugging([OPEN.chat]);
    expect(await control.picture("pc", OPEN)).toBeNull();
  });

  it("shows a window without the invisible edge that the bot's own screenshot of it has", async () => {
    const { control } = device(null);
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    const ofTheWindow = { ...OPEN, tool: "desktop_observe", arguments: { command: "screenshot", window_id: "w-1" } };
    expect(await control.call("pc", ofTheWindow, signal)).toMatchObject({ content: [{ text: expect.stringContaining('"width":15,"height":8') }, { type: "image" }] });
    const taken = await control.picture("pc", OPEN), takenLater = await control.picture("pc", OPEN);
    expect([taken, takenLater].map((small) => pngSize(Buffer.from(small!.replace("small ", ""), "base64")))).toEqual([{ width: 1, height: 1 }, { width: 1, height: 1 }]);
  });
});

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
    control.turnOver("pc", { chat: OPEN.chat, turn: OPEN.turn, stopped: false });
    await expect.poll(() => told.slice(2)).toEqual([{ browserLeft: "letters", stopped: false }, { done: "letters" }]);
  });

  it("takes no picture of the screen while a filled secret stands on a page there", async () => {
    const { control } = device(async () => done, undefined, async () => true);
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    const answer = await control.call("pc", { ...OPEN, tool: "desktop_observe", arguments: { command: "screenshot" } }, signal);
    expect(answer).toMatchObject({ content: [{ type: "text", text: expect.stringContaining("no picture of the screen is taken now") }] });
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
    expect(await call).toMatchObject({ isError: true, cut: { stopped: "pressed" }, content: [{ text: expect.stringContaining("The person stopped you on this computer") }] });
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: { stopped: "pressed" } });
    expect(await control.call("pc", { ...OPEN, turn: "turn-2" }, signal)).toEqual({ refused: "ask" });
    await expect.poll(() => told).toEqual([{ begin: "letters", real: false }, { browserLeft: "letters", stopped: true }, "end", { done: "letters" }]);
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
    const browser = createDeviceBrowser({ dataDir, takosAddresses, remember: () => {}, personsBrowser: { connected, setUp } });
    const call: DeviceBrowser["call"] = async (turn, ...more) => await connected() ? { content: [{ type: "text", text: `worked for ${turn.chat}` }], isError: false } : browser.call(turn, ...more);
    return { ...device(call, browser.setupFor), turnOver: (chat: string) => browser.done(chat, { stopped: false }) };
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
    const { setupFor, call } = createDeviceBrowser({ dataDir, takosAddresses, remember: () => {}, personsBrowser: { connected, setUp: () => Promise.reject(new Error("not asked for")) } });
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
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: { stopped: "pressed" } });
  });

  it("is refused as stopped when agent-desktop ends before the person's Stop is heard", async () => {
    const { control, stoppedOnBar } = deviceThatSetsUp(async () => {
      stoppedOnBar.push(OPEN.chat);
      throw new Error("agent-desktop stopped on that computer.");
    });
    await control.allow("pc", BOT.id, OPEN.chat, "chat");
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: { stopped: "pressed" } });
  });
});
