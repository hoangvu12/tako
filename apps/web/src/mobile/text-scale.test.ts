// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { followTextSize, readTextSize, setTextSize } from "./text-scale";

const saved = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); }, clear: () => saved.clear() });
afterEach(() => saved.clear());

describe("a text size picked in Settings", () => {
  it("applies at once, and the phone's own setting leaves the page's zoom alone", () => {
    const zoom = vi.fn();
    const off = followTextSize(zoom);
    expect(zoom).toHaveBeenLastCalledWith(100);
    setTextSize("small");
    expect(zoom).toHaveBeenLastCalledWith(88);
    expect(readTextSize()).toBe("small");
    off();
    setTextSize("larger");
    expect(zoom).toHaveBeenLastCalledWith(88);
  });

  it("reads an unknown saved value as the phone's setting", () => {
    localStorage.setItem("tako.mobile.textSize", "huge");
    expect(readTextSize()).toBe("system");
  });
});
