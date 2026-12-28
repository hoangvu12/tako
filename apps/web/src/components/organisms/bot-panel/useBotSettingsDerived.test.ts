import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  instances: [] as unknown[],
  config: null as unknown,
}));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({ state: { ...original.initialState, instances: fixture.instances, config: fixture.config }, dispatch: vi.fn() }),
  };
});
vi.mock("@/components/organisms/app-frame/DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: { packaged: false } } }) }));

const { useBotSettingsDerived } = await import("./useBotSettingsDerived");

const bot = { id: "bot-1", threadId: "t", name: "Scout", title: "Scout", description: "", notifications: false, color: "green", unread: false, modelSelection: { instanceId: "engine", model: "m" }, messages: [] } as unknown as Bot;
const engine = (capabilities: Record<string, boolean>) => [{ instanceId: "engine", capabilities } as unknown as InstanceInfo];

function derive() {
  let derived!: ReturnType<typeof useBotSettingsDerived>;
  function Capture() { derived = useBotSettingsDerived(bot); return null; }
  renderToStaticMarkup(createElement(Capture));
  return derived;
}

beforeEach(() => { vi.stubGlobal("window", {}); fixture.instances = []; fixture.config = null; });
afterEach(() => vi.unstubAllGlobals());

describe("connected apps in bot settings", () => {
  it("lets a bot use connected apps when its engine takes the app tools or the own mailbox's", () => {
    fixture.instances = engine({ appsMcp: true });
    expect(derive().canUseConnectedApps).toBe(true);
    fixture.instances = engine({ emailMcp: true });
    expect(derive().canUseConnectedApps).toBe(true);
    fixture.instances = engine({ browserMcp: true });
    expect(derive().canUseConnectedApps).toBe(false);
    fixture.instances = [];
    expect(derive().canUseConnectedApps).toBe(false);
  });
});
