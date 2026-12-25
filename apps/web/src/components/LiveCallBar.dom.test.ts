// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Bot } from "@/state/store";
import type { LiveCallState } from "../../../../packages/shared/wire";

vi.stubEnv("VITE_TAKO_LIVE_CALL", "1");
const { LiveCallBar } = await import("./LiveCallBar");
const { CallButton } = await import("./CallView");
const { currentLink } = await import("@/lib/call/link");
const { openStandInCall } = await import("@/lib/call/stand-in");
const { BotEditorStore, initialState } = await import("@/state/store");

const ada: Bot = {
  id: "ada", threadId: "thread-ada", name: "Ada", title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "m" },
};
const CALL: LiveCallState = { callId: "c1", botId: "ada", threadId: "thread-ada", client: "web", service: "deepgram", startedAt: 1, status: "live" };

let root: Root;
let host: HTMLDivElement;
let asked: Array<{ path: string; method: string; body: unknown }>;
let answers: Record<string, () => Response | Promise<Response>>;
const dispatch = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sent = (path: string) => asked.filter((request) => request.path === path && request.method === "POST").map(({ body }) => body);
const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === label);
const press = (label: string) => {
  const found = button(label);
  if (!found) throw new Error(`no "${label}" button in: ${text()}`);
  flushSync(() => found.click());
};

function chat(liveCall: LiveCallState | null = null) {
  const value = { state: { ...initialState, bots: [ada], liveCall }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const children: ReactNode = [createElement(CallButton, { key: "call", bot: ada }), createElement(LiveCallBar, { key: "bar", bot: ada })];
  flushSync(() => root.render(createElement(BotEditorStore, { value, children })));
}

beforeEach(() => {
  asked = [];
  answers = {};
  dispatch.mockClear();
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    asked.push({ path, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return await answers[path]?.() ?? json({});
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => { currentLink()?.hangUp(); });
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("a call that cannot go on", () => {
  it.each([
    ["nothing-set-up", undefined, "Open Voice settings"],
    ["key", "deepgram", "Check the key"],
    ["allowance", "deepgram", "Pick another service"],
    ["service", "deepgram", "Try again"],
    ["busy", undefined, "Try again"],
  ] as const)("says why in its own words and offers one thing to do: %s", async (trouble, service, remedy) => {
    answers["/api/voice/call/start"] = () => json({ error: "no", trouble, service }, 409);
    chat();
    press("Call Ada");
    expect(sent("/api/voice/call/start")).toEqual([{ botId: "ada", threadId: "thread-ada", client: "web" }]);
    await vi.waitFor(() => expect(button(remedy)).toBeDefined());
    expect(text()).not.toMatch(/[{}]/);
    if (service) expect(text()).toContain("Deepgram");
    press(remedy);
    if (remedy === "Try again") await vi.waitFor(() => expect(sent("/api/voice/call/start")).toHaveLength(2));
    else expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "toggleAppSettings", open: true }));
  });

  it("says the computer cannot be reached when the start gets no answer", async () => {
    answers["/api/voice/call/start"] = () => Promise.reject(new TypeError("Failed to fetch"));
    chat();
    press("Call Ada");
    await vi.waitFor(() => expect(button("Try again")).toBeDefined());
    expect(currentLink()?.view().trouble).toBe("network");
  });

  it("frees the line when this page has no microphone to give the call", async () => {
    answers["/api/voice/call/start"] = () => json({ call: { ...CALL, status: "connecting" }, sound: { kind: "relay", outputRate: 24_000 } }, 201);
    chat();
    press("Call Ada");
    await vi.waitFor(() => expect(currentLink()?.view().trouble).toBe("mic-refused"));
    expect(sent("/api/voice/call/end")).toEqual([{ callId: "c1" }]);
  });
});

describe("the bar of a running call", () => {
  it("shows the last words said, mutes, and hangs up", () => {
    const call = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    chat();
    flushSync(() => call.show({ phase: "bot", startedAt: Date.now() - 65_000, turns: [
      { id: "1", who: "person", text: "What is on today?", final: true }, { id: "2", who: "bot", text: "Two meetings.", final: false },
    ] }));
    expect(text()).toContain("1:05");
    expect(text()).toContain("Two meetings.");
    press("Mute");
    expect(call.view().muted).toBe(true);
    press("Unmute");
    expect(call.view().muted).toBe(false);
    press("Hang up");
    expect(currentLink()).toBeNull();
    expect(button("Mute")).toBeUndefined();
  });

  it("names the device another call runs on and hangs it up from here", () => {
    chat({ ...CALL, client: "desktop" });
    expect(text()).toContain("Ada");
    press("Hang up");
    expect(sent("/api/voice/call/end")).toEqual([{ callId: "c1" }]);
  });
});
