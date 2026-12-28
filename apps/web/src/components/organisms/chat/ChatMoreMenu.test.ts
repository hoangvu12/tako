// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot, InstanceInfo, Task } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), find: vi.fn(), instances: [] as InstanceInfo[] }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, instances: fixture.instances }, dispatch: fixture.dispatch }) };
});
vi.mock("@/lib/chat-find", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/chat-find")>(),
  requestChatFind: fixture.find,
}));

const { ChatMoreMenu } = await import("./ChatMoreMenu");

const task = (threadId: string, title: string, at: number, extra: Partial<Task> = {}): Task => ({
  threadId, title, createdAt: at, busy: false, activity: "idle", ...extra,
});
const bot: Bot = {
  id: "pepper", threadId: "side", mainThreadId: "main", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, activeLeafId: "hi",
  messages: [{ id: "hi", role: "bot", kind: "text", text: "Hello", at: 1 }],
  modelSelection: { instanceId: "test", model: "m" },
  tasks: [
    task("main", "Our chat", 1),
    task("side", "Trip plan", 3),
    task("routine", "Morning digest", 5, { routineRunId: "run-1" }),
    task("old", "", 2),
  ],
};

let host: HTMLDivElement;
let root: Root;
async function rowsOf(of: Bot, phoneHeader = false) {
  await act(async () => root.render(createElement(ChatMoreMenu, { bot: of, phoneHeader })));
  await act(async () => host.querySelector("button")!.click());
  await act(async () => {});
  return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
}

beforeEach(() => {
  fixture.dispatch.mockClear();
  fixture.find.mockClear();
  fixture.instances = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("ChatMoreMenu, the round ⋯ for the bot panel", () => {
  it("offers no thread items and no developer inspector, everything unlocked", async () => {
    const rows = await rowsOf(bot);
    expect(rows.map((row) => row.dataset.menuKey)).toEqual(["find", "copy", "download"]);
    expect(rows.filter((row) => row.getAttribute("aria-disabled") === "true")).toEqual([]);
  });

  it("opens the chat's find bar for the thread on screen", async () => {
    const [find] = await rowsOf(bot);
    await act(async () => find!.click());
    expect(fixture.find).toHaveBeenCalledWith("side");
  });

  it("shows Usage when the thread has some", async () => {
    const withUsage: Bot = { ...bot, tasks: bot.tasks!.map((entry) => entry.threadId === "side"
      ? { ...entry, usage: { input: 1200, output: 300, costUsd: null, turns: 2 } }
      : entry) };
    expect((await rowsOf(withUsage)).map((row) => row.dataset.menuKey)).toContain("usage");
  });
});

describe("the phone header's Model row", () => {
  const free: InstanceInfo = {
    instanceId: "opencode", driverKind: "opencodeGo", displayName: "OpenCode", access: "subscription",
    snapshot: { state: "available", authenticated: true, freeFallback: true },
    models: { default: "opencode/beam-free", options: [{ id: "opencode/beam-free", label: "Zen · Beam Free" }] },
  };
  const codex: InstanceInfo = {
    instanceId: "codex", driverKind: "codex", displayName: "Codex", access: "subscription",
    snapshot: { state: "available", authenticated: false },
    models: { default: "gpt-5.6-sol", options: [{ id: "gpt-5.6-sol", label: "GPT-5.6 Sol" }] },
  };
  const modelRow = async (instances: InstanceInfo[], modelSelection: Bot["modelSelection"]) => {
    fixture.instances = instances;
    return (await rowsOf({ ...bot, modelSelection }, true)).find((row) => row.dataset.menuKey === "model")!.textContent;
  };
  const chatgpt = { instanceId: "codex", model: "gpt-5.6-sol" };

  it("says Free model when the free backup answers", async () => {
    expect(await modelRow([free, codex], { instanceId: "opencode", model: "opencode/beam-free" })).toContain("Free model");
  });

  it("names the model of a program that only reads signed out", async () => {
    expect(await modelRow([free, codex], chatgpt)).toContain("GPT-5.6 Sol");
  });

  it("asks for a sign-in instead of naming a ChatGPT model when the app holds that sign-in", async () => {
    expect(await modelRow([free, { ...codex, snapshot: { ...codex.snapshot, chatgptPlan: true } }], chatgpt)).toContain("Sign-in required");
  });

  it("says Unavailable when ChatGPT isn't there", async () => {
    expect(await modelRow([free], chatgpt)).toContain("Unavailable");
  });
});
