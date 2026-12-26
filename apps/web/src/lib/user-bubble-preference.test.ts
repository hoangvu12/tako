import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

let local: ReturnType<typeof memoryStorage>;

beforeEach(() => {
  vi.resetModules();
  local = memoryStorage();
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("window", new EventTarget());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("color my messages", () => {
  it("is on until the person turns it off", async () => {
    const preference = await import("./user-bubble-preference");
    expect(preference.readColorUserBubbles()).toBe(true);
    local.setItem(preference.USER_BUBBLE_COLOR_KEY, "0");
    expect(preference.readColorUserBubbles()).toBe(false);
    local.setItem(preference.USER_BUBBLE_COLOR_KEY, "1");
    expect(preference.readColorUserBubbles()).toBe(true);
  });
});
