import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import { initialState, reducer, type AppState, type Bot } from "@/state/store";

vi.mock("./DesktopCapabilities", () => ({
  useDesktopCapabilities: () => ({}),
}));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, bots: [scout] }, dispatch: vi.fn() }) };
});

import { BotListItem, botRowProps } from "./Sidebar";

const scout: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false,
  modelSelection: { instanceId: "claude", model: "test" },
  messages: [{ id: "b1", role: "bot", kind: "text", text: "Repos checked.", at: 1 }] as Bot["messages"],
};

const device = { id: "laptop-c", name: "laptop-c" };
const preview = (text: string) => `>${text}<`;

function rowAfter(...frames: Array<Partial<Bot>>): string {
  const state = frames.reduce<AppState>((current, frame) => reducer(current, { type: "botPatched", bot: { ...scout, ...frame } as Bot }), { ...initialState, bots: [scout] });
  const shown = state.bots.find((bot) => bot.id === scout.id)!;
  return renderToStaticMarkup(createElement(BotListItem, botRowProps(state, vi.fn(), shown, { density: "comfortable", query: "", onMenu: vi.fn() })));
}

describe("a bot on another Device", () => {
  it("stays listed, marked offline, while its Device does not answer", () => {
    const row = rowAfter({ device, deviceOffline: true });
    expect(row).toContain("Scout");
    expect(row).toContain('data-testid="offline-mark"');
    expect(row).toContain(preview("laptop-c is offline"));
  });

  it("shows its last reply again once its Device is back", () => {
    const row = rowAfter({ deviceOffline: true }, { deviceOffline: false });
    expect(row).toContain(preview("Repos checked."));
    expect(row).not.toContain("offline-mark");
  });
});
