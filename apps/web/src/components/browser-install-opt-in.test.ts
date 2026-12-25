import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeatureFlagConfig } from "@/lib/feature-flags";
import type { InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", { location: { hostname: "localhost" } });
  vi.stubGlobal("document", { visibilityState: "visible" });
  vi.stubGlobal("localStorage", { getItem: () => "browser" });
  return { config: {} as FeatureFlagConfig, dispatch: vi.fn() };
});

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: {
        ...original.initialState,
        appSettingsSection: "computer",
        config: { box: { configured: false }, ...fixture.config },
        instances: [{
          instanceId: "fixture", driverKind: "claudeAgent", displayName: "Fixture",
          models: { default: "fixture", options: [] }, snapshot: { state: "available" },
          capabilities: { browserMcp: true },
        } as InstanceInfo],
      },
      dispatch: fixture.dispatch,
      flushBotPatches: vi.fn(),
    }),
  };
});

import { SettingsModal } from "./SettingsModal";

const settings = () => renderToStaticMarkup(createElement(SettingsModal));

beforeEach(() => {
  fixture.config = { features: { browser: false }, browserEngine: { kind: "unavailable", installable: true } };
  fixture.dispatch.mockClear();
});
afterAll(() => vi.unstubAllGlobals());

describe("browser installation opt-in", () => {
  it("offers no browser switch or install in Settings while the browser is off", () => {
    expect(settings()).not.toContain("Enable the built-in browser");
    expect(fixture.dispatch).not.toHaveBeenCalled();
  });
});
