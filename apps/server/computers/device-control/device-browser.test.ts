import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createDesktopCommands } from "../../../desktop/desktop-commands.mjs";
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

function appThatShowsBots(told: unknown[]) {
  const commands = createDesktopCommands({ isCurrent: () => true });
  commands.add("computer-use/state", () => ({ unavailable: null }));
  commands.add("computer-use/begin", ({ chat, real }) => { told.push({ begin: chat, real }); return "go"; });
  commands.add("computer-use/end", () => { told.push("end"); });
  commands.add("computer-use/done", ({ chat }) => { told.push({ done: chat }); });
  const heard: Array<Parameters<ParentPort["on"]>[1]> = [];
  const server = { postMessage: (data: object) => { for (const listener of heard) listener({ data }); } };
  return computerApp(createDesktopApp({ port: { on: (_event, listener) => { heard.push(listener); }, postMessage: (message) => { commands.receive(server, message); } }, deviceName: () => "this computer" }));
}

function device(call: DeviceBrowser["call"] | null) {
  const told: unknown[] = [];
  let cancelDebugging: (chats: string[]) => void = () => {};
  const control = startDeviceControl({
    link: { id: "pc", devices: () => [], call: () => Promise.reject(new Error("only this device")), handle() {}, rawRequest: () => Promise.reject(new Error("only this device")), handleRawRequest() {} },
    app: appThatShowsBots(told),
    agentDesktop: { command: "agent-desktop", args: [], env: {} },
    browser: call && { call, done: async (chat) => { told.push({ tabsClosed: chat }); }, onStopped: (listener) => { cancelDebugging = listener; } },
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

  it("can't be used on a device without one", async () => {
    const { control } = device(null);
    expect(await control.call("pc", OPEN, signal)).toEqual({ refused: "unsupported" });
  });
});
