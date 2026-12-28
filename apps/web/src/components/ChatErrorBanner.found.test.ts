// @vitest-environment happy-dom
import { act, createElement, useCallback, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BotEditorStore, initialState, reducer, type AppState, type InstanceInfo } from "@/state/store";
import { ChatNotice } from "./ChatErrorBanner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const claude = { instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true }, models: { default: "m", options: [] } } as unknown as InstanceInfo;
let connected: InstanceInfo[];
let turnedOn: unknown[];
let host: HTMLDivElement;
let root: Root;

function Chat({ notice }: { notice: AppState["notice"] }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, notice });
  const refreshInstances = useCallback(async () => dispatch({ type: "instances", instances: connected }), []);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: createElement(ChatNotice, { notice: state.notice }) });
}
const open = (notice: AppState["notice"]) => act(async () => root.render(createElement(Chat, { notice })));
const press = (button: string) => act(async () => document.querySelector<HTMLButtonElement>(button)!.click());
const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });

beforeEach(() => {
  connected = [];
  turnedOn = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "PATCH") turnedOn.push({ path, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(String(path).startsWith("/api/instances") ? { instances: connected } : {}), { headers: { "content-type": "application/json" } });
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the note a send with no AI gets", () => {
  it("offers the AI found on this computer, turns it on, and goes away", async () => {
    await open({ kind: "note", botName: null, text: "Claude is on this computer.", found: { instanceId: "claude", name: "Claude" } });
    expect(host.textContent).toContain("Claude is on this computer.");
    await press('[data-use-found-ai="claude"]');
    await see(() => expect(host.textContent).toBe(""));
    expect(turnedOn).toEqual([{ path: "/api/instances/claude", body: { chosen: true } }]);
  });

  it("has no button to turn one on when none was found", async () => {
    await open({ kind: "note", botName: null, text: "Connect an AI first, so bots can answer." });
    expect(host.textContent).toBe("Connect an AI first, so bots can answer.");
    expect(host.querySelector("button")).toBeNull();
  });

  it("stays, with its button, until an AI is connected, however often its window is closed", async () => {
    const closeWindow = async () => {
      await press('[data-connect-ai] button[aria-label="Close"]');
      await see(() => expect(document.querySelector("[data-connect-ai]")).toBeNull());
    };
    await open({ kind: "note", botName: null, text: "Connect an AI first.", connect: true });
    await press("[data-connect-ai-note]");
    await closeWindow();
    expect(host.textContent).toContain("Connect an AI first.");
    connected = [claude];
    await press("[data-connect-ai-note]");
    await see(() => expect(document.querySelector('[data-connect-ai] [data-connected][aria-label*="Claude"]')).not.toBeNull());
    await closeWindow();
    await see(() => expect(host.textContent).toBe(""));
  });
});
