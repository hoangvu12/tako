// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { OtherDeviceContext, type OtherDevice } from "./other-device";
import { claudeCodeFor, mcpServerLabel, mcpServersForBot, mcpServersOfBot, updateMcpServers, useMcpServers } from "./mcp-servers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("mcpServersForBot", () => {
  const all = [
    { name: "notes", enabled: true },
    { name: "linear", enabled: true },
    { name: "off", enabled: false },
  ];

  it("gives a bot without a list every enabled server", () => {
    expect(mcpServersForBot(all, undefined, "b1").map((s) => s.name)).toEqual(["notes", "linear"]);
    expect(mcpServersForBot(all, null, "b1").map((s) => s.name)).toEqual(["notes", "linear"]);
  });

  it("narrows to the bot's own names and never revives a disabled server", () => {
    expect(mcpServersForBot(all, ["linear", "off", "gone"], "b1").map((s) => s.name)).toEqual(["linear"]);
    expect(mcpServersForBot(all, [], "b1")).toEqual([]);
  });

  it("never gives a bot another bot's own server", () => {
    const owned = [...all, { name: "blender", enabled: true, bot: "ingo" }];
    expect(mcpServersForBot(owned, undefined, "ingo").map((s) => s.name)).toEqual(["notes", "linear", "blender"]);
    expect(mcpServersForBot(owned, ["blender"], "pepe")).toEqual([]);
    expect(mcpServersOfBot(owned, "pepe").map((s) => s.name)).toEqual(["notes", "linear", "off"]);
  });
});

describe("the person's Claude Code servers", () => {
  const all = [{ name: "notes", enabled: true }];
  const instances = [{ instanceId: "claude", driverKind: "claudeAgent" }, { instanceId: "codex", driverKind: "codex" }];
  const pool = ["claude-code:github"];

  it("join the switches of a bot on Claude Code only, shown by their own names", () => {
    const rows = mcpServersOfBot(all, "b1", claudeCodeFor(pool, instances, { modelSelection: { instanceId: "claude" } }));
    expect(rows.map(mcpServerLabel)).toEqual(["notes", "github"]);
    expect(mcpServersForBot(rows, ["claude-code:github"], "b1").map((server) => server.name)).toEqual(["claude-code:github"]);
    expect(mcpServersForBot(rows, undefined, "b1").map((server) => server.name)).toEqual(["notes", "claude-code:github"]);
    expect(claudeCodeFor(pool, instances, { modelSelection: { instanceId: "codex" } })).toEqual([]);
  });
});

describe("the tool servers a screen shows", () => {
  const notes = { name: "notes", enabled: true };
  const changed = { name: "notes", enabled: false };
  let roots: Root[] = [];
  let asks: Array<{ path: string; answer: (body: object, status?: number) => Promise<void> }> = [];

  beforeEach(() => {
    asks = [];
    updateMcpServers([notes]);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((path) => new Promise((resolve) => {
      asks.push({ path: String(path), answer: (body, status = 200) => act(async () => {
        resolve(new Response(JSON.stringify(body), { status }));
        for (let i = 0; i < 10; i++) await Promise.resolve();
      }) });
    })));
  });
  afterEach(() => { act(() => { for (const root of roots) root.unmount(); }); roots = []; vi.unstubAllGlobals(); });

  async function open(device: OtherDevice | null = null) {
    const shown = {} as { now: ReturnType<typeof useMcpServers> };
    function Screen() { shown.now = useMcpServers(); return null; }
    const root = createRoot(document.createElement("div"));
    roots.push(root);
    await act(async () => root.render(createElement(OtherDeviceContext, { value: device }, createElement(Screen))));
    return shown;
  }

  it("are the last known ones at once, then the server's answer", async () => {
    const screen = await open();
    expect(screen.now.servers).toEqual([notes]);
    await asks[0]!.answer({ servers: [changed] });
    expect(screen.now.servers).toEqual([changed]);
  });

  it("never go back to an answer older than a later read", async () => {
    const screen = await open();
    act(() => { void screen.now.refresh(); });
    await asks[1]!.answer({ servers: [changed] });
    await asks[0]!.answer({ servers: [notes] });
    expect(screen.now.servers).toEqual([changed]);
  });

  it("keep a change made while a read was on its way", async () => {
    const screen = await open();
    act(() => updateMcpServers([changed]));
    await asks[0]!.answer({ servers: [notes] });
    expect(screen.now).toMatchObject({ servers: [changed], error: false });
  });

  it("keep the person's Claude Code servers when a save replaces the others", async () => {
    const screen = await open();
    await asks[0]!.answer({ servers: [notes], claudeCode: ["claude-code:github"] });
    act(() => updateMcpServers([changed]));
    expect(screen.now).toMatchObject({ servers: [changed], claudeCode: ["claude-code:github"] });
  });

  it("stay on screen when a read fails, and a retry clears the error", async () => {
    const screen = await open();
    await asks[0]!.answer({ error: "no" }, 400);
    expect(screen.now).toMatchObject({ servers: [notes], error: true });
    act(() => { void screen.now.refresh(); });
    await asks[1]!.answer({ servers: [changed] });
    expect(screen.now).toMatchObject({ servers: [changed], error: false });
  });

  it("are the bot's own device's for a bot on another device, and leave this device's list alone", async () => {
    const there = await open({ id: "laptop-c", name: "laptop-c", offline: false });
    expect(there.now.servers).toBeNull();
    expect(asks[0]!.path).toBe("/api/mcp/servers?onDevice=laptop-c");
    await asks[0]!.answer({ servers: [{ name: "blender", enabled: true }] });
    expect(there.now.servers).toEqual([{ name: "blender", enabled: true }]);
    expect((await open()).now.servers).toEqual([notes]);
  });
});
