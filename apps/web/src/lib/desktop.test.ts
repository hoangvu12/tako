import { afterEach, describe, expect, it, vi } from "vite-plus/test";

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("the bridge that resets a switch's approval to Ask", () => {
  it("is the desktop's own bridge, except on a paired desktop, where the host takes the switch", async () => {
    const approvals = { setMode: vi.fn() };
    const { askResetBridge } = await import("./desktop");
    vi.stubGlobal("window", { duskDesktop: { approvals } });
    expect(askResetBridge()).toBe(approvals);
    vi.stubGlobal("window", { duskDesktop: { approvals, remoteClient: { active: true } } });
    expect(askResetBridge()).toBeUndefined();
    vi.stubGlobal("window", {});
    expect(askResetBridge()).toBeUndefined();
  });
});

describe("initial desktop capabilities", () => {
  it.each([
    ["darwin", { available: true, engine: "apple-speech", onDevice: true }],
    ["win32", { available: true, engine: "windows-speech", onDevice: true }],
    ["linux", { available: true, engine: "fish-audio", onDevice: false }],
    ["freebsd", { available: false, engine: "none", onDevice: false, reasonCode: "unsupported-platform" }],
  ])("report dictation on %s", async (platform, dictation) => {
    vi.stubGlobal("window", { duskDesktop: { platform } });
    const desktop = await import("./desktop");
    expect(desktop.initialDesktopCapabilities().dictation).toEqual(dictation);
  });

  it("report no dictation in a browser", async () => {
    vi.stubGlobal("window", {});
    const desktop = await import("./desktop");
    expect(desktop.initialDesktopCapabilities().dictation).toMatchObject({ available: false, reasonCode: "desktop-app-required" });
  });
});
