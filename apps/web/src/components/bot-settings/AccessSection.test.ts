import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { StoreProvider, type Bot, type ConfigStatus } from "@/state/store";

const fixture = vi.hoisted(() => ({ config: null as unknown }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: fixture.config ?? original.initialState.config }, dispatch: vi.fn() }) };
});

// DesktopCapabilities reads window.takoDesktop at module scope, and this suite runs in the node environment.
vi.mock("../DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({ capabilities: { host: { homeDir: undefined } } }),
}));

beforeEach(() => {
  vi.stubGlobal("window", {});
  fixture.config = null;
});
afterEach(() => vi.unstubAllGlobals());

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Scout",
    title: "Scout",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

describe("a bot's own server where it works", () => {
  const renderField = async (bot: Bot, draft = false) => {
    const { BotServerField } = await import("./AccessSection");
    const { BotEditorContext } = await import("./BotEditorContext");
    const { api } = await import("@/state/store");
    return renderToStaticMarkup(createElement(StoreProvider, null,
      createElement(BotEditorContext.Provider, { value: { request: api, draft } }, createElement(BotServerField, { bot }))));
  };

  it("is offered on a saved desktop bot that works on this computer and no server is set up yet", async () => {
    fixture.config = { vps: { configured: false, sshAlias: "" } } as Partial<ConfigStatus>;
    const html = await renderField(makeBot({ computer: "local" }));
    expect(html).toContain("Server (SSH alias)");
    expect(html).toContain("Type an SSH alias from your SSH config. Only this bot uses it.");
    expect(await renderField(makeBot({ computer: "local", vpsAlias: "nas-vm" }))).toContain('value="nas-vm"');
  });

  it("is not offered in a draft", async () => {
    expect(await renderField(makeBot(), true)).toBe("");
  });

  it("lets the cloud desktop be chosen once the bot has its own server", async () => {
    const { placeFacts } = await import("@/lib/place-view");
    const seat = { server: "pc" as const, role: "admin" as const, mode: "simple" as const };
    const config = { vps: { configured: false, sshAlias: "" } } as ConfigStatus;
    expect(placeFacts({ bot: makeBot(), place: "cloud", seat, config, instances: [] }).vpsConfigured).toBe(false);
    expect(placeFacts({ bot: makeBot({ vpsAlias: "nas-vm" }), place: "cloud", seat, config, instances: [] }).vpsConfigured).toBe(true);
    const everyBot = { vps: { configured: false, sshAlias: "", anyBot: true } } as ConfigStatus;
    expect(placeFacts({ bot: makeBot(), place: "cloud", seat, config: everyBot, instances: [] }).vpsConfigured, "a cloud computer made by itself").toBe(true);
  });
});
