import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { CALL_MODE_KEY, effectiveCallMode, parseCallMode } from "./call-mode";

describe("call mode", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("defaults to taking turns and accepts only known modes", () => {
    expect(parseCallMode(null)).toBe("turns");
    expect(parseCallMode("live")).toBe("live");
    expect(parseCallMode("LIVE")).toBe("turns");
  });

  it("makes the call Live wherever taking turns can't run, and keeps the choice where it can", () => {
    for (const stored of ["turns", "live"] as const) {
      expect(effectiveCallMode(stored, { turnsHere: false, canLive: true }), stored).toBe("live");
      expect(effectiveCallMode(stored, { turnsHere: true, canLive: true }), stored).toBe(stored);
      expect(effectiveCallMode(stored, { turnsHere: false, canLive: false }), stored).toBe(stored);
    }
  });

  it("remembers the choice and survives storage that refuses writes", async () => {
    const stored = new Map<string, string>([[CALL_MODE_KEY, "live"]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
    const mode = await import("./call-mode");
    expect(mode.callMode()).toBe("live");
    mode.setCallMode("turns");
    expect(stored.get(CALL_MODE_KEY)).toBe("turns");

    vi.resetModules();
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    const blocked = await import("./call-mode");
    expect(blocked.callMode()).toBe("turns");
    blocked.setCallMode("live");
    expect(blocked.callMode()).toBe("live");
  });
});
