// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";
import type { InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ calls: [] as Array<{ path: string; body?: unknown }>, instances: [] as InstanceInfo[], dispatch: vi.fn(), refresh: vi.fn(async () => {}) }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: fixture.instances }, dispatch: fixture.dispatch, refreshInstances: fixture.refresh }),
  api: async (path: string, init?: RequestInit) => { fixture.calls.push({ path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) }); return {}; },
}));
const { ChatNotice } = await import("./ChatErrorBanner");

describe("the note a send with no AI gets", () => {
  it("offers the AI found on this computer, turns it on, and clears itself", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    flushSync(() => root.render(createElement(ChatNotice, { notice: { kind: "note", botName: null, text: "Claude is on this computer.", found: { instanceId: "claude", name: "Claude" } } })));
    expect(host.textContent).toContain("Claude is on this computer.");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-use-found-ai="claude"]')!.click());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fixture.calls).toEqual([{ path: "/api/instances/claude", body: { chosen: true } }]);
    expect(fixture.refresh).toHaveBeenCalled();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "notice", notice: null });
    flushSync(() => root.render(createElement(ChatNotice, { notice: { kind: "note", botName: null, text: "Connect an AI first, so bots can answer." } })));
    expect(host.querySelector("[data-use-found-ai]")).toBeNull();
    flushSync(() => root.unmount());
  });

  it("keeps Connect an AI until one is connected, however often its window is closed", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const show = () => flushSync(() => root.render(createElement(ChatNotice, { notice: { kind: "note", botName: null, text: "Connect an AI first.", connect: true } })));
    const closeWindow = async () => {
      flushSync(() => host.querySelector<HTMLButtonElement>("[data-connect-ai-note]")!.click());
      flushSync(() => document.querySelector<HTMLButtonElement>('[data-connect-ai] button[aria-label="Close"]')!.click());
      await vi.waitFor(() => expect(document.querySelector("[data-connect-ai]")).toBeNull());
    };
    fixture.dispatch.mockClear();
    show();
    await closeWindow();
    expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: "notice", notice: null });
    fixture.instances = [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true }, models: { default: "m", options: [] } } as unknown as InstanceInfo];
    show();
    await closeWindow();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "notice", notice: null });
    flushSync(() => root.unmount());
  });
});
