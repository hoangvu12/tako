// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const screens = { ...await import("@/components/organisms/app-frame/lazy-screens"), ...await import("@/components/organisms/app-frame/desktop-screens") };
const { kindOf } = await import("@/components/organisms/right-side/tab-kinds");
const { lazyScreen, preloadScreens } = screens;
const allScreens = () => [...Object.values(screens), kindOf({ kind: "inbox" }).Draw]
  .filter((value): value is ReturnType<typeof lazyScreen> => typeof value === "function" && "preload" in value);
const stubPreloads = () => allScreens()
  .map((screen) => vi.spyOn(screen, "preload").mockResolvedValue(() => null));

let root: Root | null = null;
function render(element: ReturnType<typeof createElement>) {
  if (!root) {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  }
  flushSync(() => root!.render(element));
  return document.body.innerHTML;
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const Label = ({ text }: { text: string }) => createElement("p", null, text);
type Loaded = Promise<typeof Label>;

afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const serverAnswers = () => vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>")));

describe("lazyScreen", () => {
  it("renders an already fetched screen in the same commit that mounts it", async () => {
    const Screen = lazyScreen("Settings", async () => Label);
    await Screen.preload();
    expect(render(createElement(Screen, { text: "Settings" }))).toBe("<div><p>Settings</p></div>");
  });

  it("renders nothing before its chunk arrives, then the screen", async () => {
    let arrive!: (component: typeof Label) => void;
    const load = vi.fn((): Loaded => new Promise((resolve) => (arrive = resolve)));
    const Screen = lazyScreen("routines", load);
    expect(render(createElement(Screen, { text: "routines" }))).toBe("<div></div>");
    arrive(Label);
    await settle();
    expect(document.body.innerHTML).toBe("<div><p>routines</p></div>");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("fetches a chunk once, however many places ask for it", async () => {
    const load = vi.fn(async () => Label);
    const Screen = lazyScreen("Inspector", load);
    render(createElement("div", null, createElement(Screen, { text: "a" }), createElement(Screen, { text: "b" })));
    await Promise.all([Screen.preload(), Screen.preload()]);
    await settle();
    expect(document.body.textContent).toBe("ab");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps the screen's own state across re-renders once it has loaded", async () => {
    let mounts = 0;
    const Counter = ({ text }: { text: string }) => {
      const [id] = useState(() => ++mounts);
      return createElement("p", null, `${text}${id}`);
    };
    const Screen = lazyScreen("Counter", async () => Counter);
    render(createElement(Screen, { text: "x" }));
    await settle();
    render(createElement(Screen, { text: "y" }));
    expect(document.body.textContent).toBe("y1");
    expect(mounts).toBe(1);
  });

  it("a chunk that keeps failing shows a reload notice for that screen only, and logs it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    serverAnswers();
    sessionStorage.setItem("tako.staleChunkReloadAt", String(Date.now()));
    const load = vi.fn((): Loaded => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    const Screen = lazyScreen("TeamMapPage", load);
    render(createElement("main", null, "chat", createElement(Screen, { text: "team map" })));
    await settle();
    expect(document.querySelector("main")!.outerHTML).toBe("<main>chat</main>");
    const notice = document.querySelector<HTMLElement>('[role="alert"]');
    expect(notice?.textContent).toContain("didn’t load");
    expect(document.body.textContent).not.toContain("team map");
    expect(errors).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledTimes(2);
    expect(String(warnings.mock.calls[0]![0])).toContain("TeamMapPage");
    expect(reload).not.toHaveBeenCalled();
    notice!.querySelector("button")!.click();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads the window once on its own when a chunk keeps failing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    serverAnswers();
    sessionStorage.removeItem("tako.staleChunkReloadAt");
    const Screen = lazyScreen("InboxPanel", (): Loaded => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
    render(createElement(Screen, { text: "inbox" }));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    render(createElement("p"));
    render(createElement(Screen, { text: "inbox" }));
    await settle();
    expect(reload, "never a reload loop").toHaveBeenCalledTimes(1);
  });

  it("a screen fetched ahead that fails leaves the window alone", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    serverAnswers();
    sessionStorage.removeItem("tako.staleChunkReloadAt");
    await expect(lazyScreen("InboxPanel", (): Loaded => Promise.reject(new TypeError("Failed to fetch dynamically imported module"))).preload()).rejects.toThrow(TypeError);
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("a screen opened while the connection is down says so, and opens by itself when it is back", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    let cut = true;
    vi.stubGlobal("fetch", vi.fn(async () => { if (cut) throw new TypeError("Failed to fetch"); return new Response("<html></html>"); }));
    const load = vi.fn(async () => { if (cut) throw new TypeError("Failed to fetch dynamically imported module"); return Label; });
    const Screen = lazyScreen("Settings", load);
    render(createElement(Screen, { text: "settings" }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(document.querySelector('[role="status"]')?.textContent).toBe("This opens when the connection is back.");
    expect(document.querySelector("button")).toBeNull();
    expect(load, "one fetch while it is down").toHaveBeenCalledTimes(1);
    cut = false;
    await vi.advanceTimersByTimeAsync(2_000);
    vi.useRealTimers();
    await settle();
    expect(document.body.textContent).toBe("settings");
    expect(reload).not.toHaveBeenCalled();
  });

  it("a screen closed before its chunk fails leaves nothing behind", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let fail!: (error: Error) => void;
    const Screen = lazyScreen("PlaylistPanel", (): Loaded => new Promise((_, reject) => (fail = reject)));
    render(createElement(Screen, { text: "activity" }));
    render(createElement("p", null, "chat"));
    fail(new TypeError("Failed to fetch dynamically imported module"));
    await settle();
    expect(document.body.innerHTML).toBe("<div><p>chat</p></div>");
  });
});

describe("preloadScreens", () => {
  it("a page on this machine fetches nothing ahead: each screen loads when it opens", () => {
    vi.useFakeTimers();
    const preloads = stubPreloads();
    expect(preloads.length).toBe(8);
    for (const host of ["127.0.0.1", "localhost", "[::1]"]) preloadScreens(host);
    vi.runAllTimers();
    for (const preload of preloads) expect(preload).not.toHaveBeenCalled();
  });

  it("in dev mode, a local page still preloads screens one per idle moment after launch", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const panel = await import("@/components/organisms/bot-panel/panel-screens");
    const panelPreloads = [panel.PanelDetailsTab, panel.PanelAdvancedTab, panel.PanelPageBody, panel.PanelAvatarEditor]
      .map((screen) => vi.spyOn(screen, "preload").mockResolvedValue(() => null));
    const preloads = stubPreloads();
    preloadScreens("127.0.0.1", true);
    vi.advanceTimersByTime(1_499);
    for (const preload of [...preloads, ...panelPreloads]) expect(preload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(screens.SettingsModal.preload).toHaveBeenCalledTimes(1);
    for (const preload of panelPreloads) expect(preload).toHaveBeenCalledTimes(1);
  });

  it("a Cloud page fetches the screens after launch, one per idle moment, and can be cancelled", async () => {
    vi.useFakeTimers();
    const idle: Array<() => void> = [];
    const cancel = vi.fn();
    vi.stubGlobal("requestIdleCallback", (run: () => void, options: { timeout: number }) => {
      expect(options.timeout).toBeGreaterThan(0);
      idle.push(run);
      return idle.length;
    });
    vi.stubGlobal("cancelIdleCallback", cancel);
    const preloads = stubPreloads();
    const called = () => preloads.filter((preload) => preload.mock.calls.length > 0).length;
    const stop = preloadScreens("cloud.example");
    vi.advanceTimersByTime(4_999);
    expect(idle.length, "nothing during launch").toBe(0);
    vi.advanceTimersByTime(1);
    expect(idle.length).toBe(1);
    expect(called()).toBe(0);
    idle.shift()!();
    expect(called(), "one at a time").toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(idle.length, "the next waits for the last to arrive").toBe(1);
    idle.shift()!();
    expect(called()).toBe(2);
    await vi.advanceTimersByTimeAsync(0);
    stop();
    expect(cancel).toHaveBeenCalledTimes(1);
    while (idle.length) idle.shift()!();
    await vi.advanceTimersByTimeAsync(0);
    expect(idle.length, "nothing after cancel").toBe(0);
  });

  it("reaches every screen on a Cloud page, by timer where requestIdleCallback is missing", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preloads = stubPreloads();
    preloadScreens("cloud.example");
    for (const preload of preloads) expect(preload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    const rarelyOpened = [screens.PhoneAppDialog, screens.TeamLibraryPanel, screens.TraceDialog, screens.PlaceSetupSheet];
    for (const screen of allScreens()) expect(screen.preload).toHaveBeenCalledTimes(rarelyOpened.includes(screen as never) ? 0 : 1);
  });

  it("a window opened onto Settings fetches Settings at once, not when idle", async () => {
    let settingsFetched = false;
    vi.resetModules();
    vi.doMock("@/components/organisms/settings/SettingsModal", () => {
      settingsFetched = true;
      return { SettingsModal: () => null };
    });
    window.history.replaceState(null, "", "/?desktop-settings=workspaces");
    try {
      await import("@/components/organisms/app-frame/desktop-screens");
      await vi.dynamicImportSettled();
      expect(settingsFetched).toBe(true);
    } finally {
      vi.doUnmock("@/components/organisms/settings/SettingsModal");
      window.history.replaceState(null, "", "/");
    }
  });
});

// Rollup splits a module out only when nothing on the launch path imports it.
describe("launch bundle", () => {
  const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
  const resolve = (from: string, specifier: string) => {
    const base = specifier.startsWith("@/") ? join(srcRoot, specifier.slice(2))
      : specifier.startsWith(".") ? join(dirname(from), specifier) : null;
    if (!base) return null;
    for (const candidate of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
      if (/\.(tsx?|json)$/.test(candidate) && existsSync(candidate)) return candidate;
    }
    return null;
  };
  const staticImports = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\s)(?:[^"'`;]*?\sfrom\s+)?["']([^"']+)["']/g;
  const launchModules = (...entries: string[]) => {
    const seen = new Set<string>();
    const queue = (entries.length ? entries : ["main.tsx", "App.tsx"]).map((entry) => join(srcRoot, entry));
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      if (file.endsWith(".json")) continue;
      for (const [, specifier] of readFileSync(file, "utf8").matchAll(staticImports)) {
        const target = resolve(file, specifier!);
        if (target) queue.push(target);
      }
    }
    // join() writes backslashes on Windows.
    return new Set([...seen].map((file) => file.slice(srcRoot.length + 1).split(sep).join("/")));
  };

  it("leaves the on-request screens out of it", () => {
    const reached = launchModules();
    expect(reached.has("App.tsx")).toBe(true);
    expect(reached.has("components/organisms/sidebar/Sidebar.tsx")).toBe(true);
    expect(reached.has("components/organisms/bot-panel/BotSettingsDialog.tsx"), "the saved right panel renders with the app").toBe(true);
    expect(reached.has("components/organisms/bot-panel/PanelShell.tsx")).toBe(true);
    expect(reached.has("components/organisms/bot-panel/PanelHero.tsx")).toBe(true);
    expect(reached.has("components/organisms/bot-panel/pages.tsx"), "rare panel pages stay deferred").toBe(false);
    const deferred = [
      "organisms/computers/ComputerPanel", "organisms/app-frame/KeyboardShortcutsModal",
      "organisms/phone-setup/PhoneAppDialog", "organisms/phone-setup/PhoneSetupFlow", "organisms/settings/SettingsModal", "organisms/onboarding/TeamLibraryPanel",
    ].map((name) => `components/${name}.tsx`);
    expect(deferred.filter((file) => reached.has(file))).toEqual([]);
    expect(reached.has("lib/team-import.ts"), "the team library brings the YAML parser in").toBe(false);
  });

  it("the sign-in and reconnect pages leave the app out", () => {
    const page = launchModules("main.tsx");
    expect(page.has("pair/PairPage.tsx")).toBe(true);
    expect(page.has("components/organisms/app-frame/ReconnectScreen.tsx")).toBe(true);
    expect(["App.tsx", "state/store.tsx", "components/organisms/sidebar/Sidebar.tsx", "components/organisms/chat/ChatView.tsx"].filter((file) => page.has(file))).toEqual([]);
  });

  it("carries English and no other language: the one a person chose loads before the first render", () => {
    expect([...launchModules()].filter((file) => file.startsWith("locales/")).sort()).toEqual(["locales/en.json", "locales/index.ts"]);
  });

  it("keeps the window's rail page apart from the app", () => {
    const rail = launchModules("rail.tsx");
    expect(rail.has("components/organisms/app-frame/ChromeRail.tsx")).toBe(true);
    expect(["App.tsx", "state/store.tsx", "components/organisms/sidebar/Sidebar.tsx", "components/organisms/chat/ChatView.tsx"].filter((file) => rail.has(file))).toEqual([]);
    expect([...rail].filter((file) => file.startsWith("locales/")).sort()).toEqual(["locales/en.json", "locales/index.ts"]);
  });
});
