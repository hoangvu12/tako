import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const values = new Map<string, string>();
const os = { dark: false, listeners: new Set<() => void>() };

async function boot() {
  vi.resetModules();
  const skins = await import("./skins");
  skins.applySkinChoice(skins.readSkinChoice());
  return { skin: document.documentElement.dataset.skin, stored: values.get("tako-skin") };
}

function setOsDark(dark: boolean) {
  os.dark = dark;
  for (const listener of os.listeners) listener();
}

beforeEach(() => {
  values.clear();
  os.dark = false;
  os.listeners.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string> } });
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query === "(prefers-color-scheme: dark)" && os.dark; },
    addEventListener: (_type: string, listener: () => void) => { os.listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { os.listeners.delete(listener); },
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("default skin", () => {
  it("opens a fresh install following the computer's light or dark setting, in Simple mode, and keeps following it", async () => {
    expect(await boot()).toEqual({ skin: "grok", stored: "system" });
    os.dark = true;
    expect(await boot()).toEqual({ skin: "grok-dark", stored: "system" });
  });

  it("switches between Grok and Grok Dark when the computer does, while following it", async () => {
    await boot();
    setOsDark(true);
    expect(document.documentElement.dataset.skin).toBe("grok-dark");
    setOsDark(false);
    expect(document.documentElement.dataset.skin).toBe("grok");
  });

  it("says dark or light on the page's root with every skin it wears", async () => {
    await boot();
    expect(document.documentElement.dataset.scheme).toBe("light");
    setOsDark(true);
    expect(document.documentElement.dataset.scheme).toBe("dark");
    const skins = await import("./skins");
    skins.applySkin("linen");
    expect(document.documentElement.dataset.scheme).toBe("light");
    skins.wearSkin("foundry");
    expect(document.documentElement.dataset).toMatchObject({ skin: "foundry", scheme: "dark" });
    skins.wearSkin("no-such-skin");
    expect(document.documentElement.dataset).toMatchObject({ skin: "foundry", scheme: "dark" });
  });

  it("stops following the computer once someone picks a skin", async () => {
    await boot();
    const skins = await import("./skins");
    skins.applySkin("meadow");
    setOsDark(true);
    expect(document.documentElement.dataset.skin).toBe("meadow");
    expect(values.get("tako-skin")).toBe("meadow");
  });

  it("always honours a skin someone chose", async () => {
    values.set("tako-skin", "lagoon");
    expect(await boot()).toMatchObject({ skin: "lagoon" });
  });

  it("shows System as the theme in Appearance on a fresh install", async () => {
    os.dark = true;
    await boot();
    const { ThemeRow } = await import("@/components/ThemeRow");
    const theme = renderToStaticMarkup(createElement(ThemeRow));
    expect(theme.match(/role="combobox" aria-label="Theme"[^>]*>(?:<[^>]+>)*([^<]+)</)?.[1]).toBe("Follow system");
  });
});
