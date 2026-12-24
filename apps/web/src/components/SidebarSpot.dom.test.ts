// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { AppUpdateState } from "../../../desktop/app-update.mjs";
import { SidebarSpot } from "./SidebarSpot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tell: (state: AppUpdateState) => void = () => {};
let now: AppUpdateState = { ready: null, available: null, progress: null };
const bridge = {
  state: vi.fn(async () => now),
  restart: vi.fn(async () => true),
  download: vi.fn(async () => "0.2.7" as string | null),
  open: vi.fn(async () => true),
  move: vi.fn(async () => true),
  seen: vi.fn(async () => {}),
  onState: vi.fn((cb: (state: AppUpdateState) => void) => { tell = cb; return () => {}; }),
};
const openExternal = vi.fn(async () => true);

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  });
  now = { ready: null, available: null, progress: null, mode: "self" };
  (window as unknown as { duskDesktop: unknown }).duskDesktop = { appUpdate: bridge, openExternal };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const spot = () => host.querySelector<HTMLButtonElement>("[data-sidebar-spot]");
const mount = async (round = false) => {
  await act(async () => { root.render(createElement(SidebarSpot, { round })); });
};
const hear = async (state: AppUpdateState) => { await act(async () => { tell(state); }); };

describe("the sidebar's update spot", () => {
  it("is empty until an update comes", async () => {
    await mount();
    expect(spot()).toBeNull();
    expect(host.firstElementChild).toBeNull();
  });

  it("on a mac that installs its own: the found update, its download, then Restart to update", async () => {
    await mount();
    await hear({ ready: null, available: "0.2.7", progress: null, mode: "self" });
    expect(spot()?.dataset.appUpdateState).toBe("available");
    expect(spot()?.textContent).toBe("Update");
    await hear({ ready: null, available: "0.2.7", progress: 0.4, mode: "self" });
    expect(spot()?.textContent).toBe("Downloading update40%");
    expect(spot()?.getAttribute("aria-busy")).toBe("true");
    await hear({ ready: "0.2.7", available: "0.2.7", progress: null, mode: "self" });
    expect(spot()?.dataset.sidebarSpot).toBe("update");
    expect(spot()?.textContent).toBe("Restart to update");
    await act(async () => { spot()!.click(); });
    expect(bridge.restart).toHaveBeenCalledTimes(1);
    await hear({ ready: null, available: null, progress: null, mode: "self" });
    expect(spot()).toBeNull();
  });

  it("a click on a found update downloads it, then restarts into it once it's ready", async () => {
    now = { ready: null, available: "0.2.7", progress: null, mode: "self" };
    await mount();
    await act(async () => { spot()!.click(); });
    expect(bridge.download).toHaveBeenCalledTimes(1);
    expect(spot()?.dataset.appUpdateState).toBe("downloading");
    await hear({ ready: "0.2.7", available: "0.2.7", progress: null, mode: "self" });
    expect(bridge.restart).toHaveBeenCalledTimes(1);
  });

  it("a download that failed says so and offers the releases page, instead of trying again in silence", async () => {
    now = { ready: null, available: "0.2.7", progress: null, mode: "self" };
    bridge.download.mockImplementationOnce(async () => { tell({ ready: null, available: "0.2.7", progress: null, checking: false, failed: true, mode: "self" }); return null; });
    await mount();
    await act(async () => { spot()!.click(); });
    expect(spot()?.dataset.appUpdateState).toBe("failed");
    expect(spot()?.textContent).toBe("Download from GitHub");
    await act(async () => { spot()!.click(); });
    expect(bridge.open).toHaveBeenCalledTimes(1);
    expect(bridge.download).toHaveBeenCalledTimes(1);
  });

  it("a dropped connection shows the paused download with how far it got, then picks up", async () => {
    await mount();
    await hear({ ready: null, available: "0.2.7", progress: 0.42, retrying: true, checking: true, mode: "self" });
    expect(spot()?.dataset.appUpdateState).toBe("retrying");
    expect(spot()?.textContent).toBe("Retrying download42%");
    expect(spot()?.getAttribute("aria-busy")).toBe("true");
    await hear({ ready: null, available: "0.2.7", progress: 0.43, retrying: false, checking: true, mode: "self" });
    expect(spot()?.textContent).toBe("Downloading update43%");
  });

  it("a press shows the check at once, even before a version is known", async () => {
    now = { ready: null, available: "0.2.7", progress: null, mode: "self" };
    bridge.download.mockImplementationOnce(() => new Promise(() => {}));
    await mount();
    await act(async () => { spot()!.click(); });
    await hear({ ready: null, available: null, progress: null, checking: true, mode: "self" });
    expect(spot()?.dataset.appUpdateState).toBe("checking");
    expect(spot()?.textContent).toBe("Checking for updates");
  });

  it("a mac running from Downloads or a disk image is asked to move to Applications", async () => {
    now = { ready: null, available: "0.2.7", progress: null, blocked: "move", mode: "self" };
    await mount();
    expect(spot()?.dataset.appUpdateState).toBe("move");
    expect(spot()?.textContent).toBe("Move to Applications");
    await act(async () => { spot()!.click(); });
    expect(bridge.move).toHaveBeenCalledTimes(1);
    expect(bridge.download).not.toHaveBeenCalled();
  });

  it("on Windows and Linux: Download update, which opens the installer", async () => {
    now = { ready: null, available: "0.2.7", progress: null, mode: "notice", manual: { version: "0.2.7", url: "https://dusk.bot/releases/0.2.7/DuskBot-0.2.7-setup.exe" } };
    await mount();
    expect(spot()?.dataset.appUpdateState).toBe("manual");
    expect(spot()?.textContent).toBe("Download update");
    await act(async () => { spot()!.click(); });
    expect(bridge.open).toHaveBeenCalledTimes(1);
    expect(bridge.download).not.toHaveBeenCalled();
    expect(bridge.restart).not.toHaveBeenCalled();
  });

  it("stays empty when nothing newer is out", async () => {
    now = { ready: null, available: null, mode: "notice", manual: null };
    await mount();
    expect(spot()).toBeNull();
  });

  it("offers the app's own restart on a client of another server, and is empty in a browser", async () => {
    (window as unknown as { duskDesktop: unknown }).duskDesktop = { appUpdate: bridge, remoteClient: { active: true } };
    now = { ready: "0.2.7", available: "0.2.7", progress: null, mode: "self" };
    await mount();
    expect(spot()?.dataset.sidebarSpot).toBe("update");
    expect(spot()?.textContent).toContain("Restart to update");
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    (window as unknown as { duskDesktop: unknown }).duskDesktop = undefined;
    await mount();
    expect(spot()).toBeNull();
  });

  it("folded, is one round button named by its words, which acts on one press", async () => {
    await mount(true);
    expect(spot()).toBeNull();
    await hear({ ready: null, available: "0.2.7", progress: 0.4, mode: "self" });
    expect([spot()?.getAttribute("aria-label"), spot()?.title, spot()?.textContent]).toEqual(["Downloading update", "Downloading update", ""]);
    await hear({ ready: "0.2.7", available: "0.2.7", progress: null, mode: "self" });
    expect(spot()?.getAttribute("aria-label")).toBe("Restart to update");
    await act(async () => { spot()!.click(); });
    expect(bridge.restart).toHaveBeenCalledTimes(1);
  });

  it("shows app updates, and no updated line, when there is nothing else", async () => {
    now = { ready: null, available: null, progress: null, mode: "self", updated: "0.2.25" };
    await mount();
    expect(spot()).toBeNull();
    expect(host.firstElementChild).toBeNull();
    expect(host.textContent).not.toContain("0.2.25");
    expect(bridge.seen).toHaveBeenCalled();

    await hear({ ready: "0.2.26", available: "0.2.26", progress: null, mode: "self" });
    expect(spot()?.dataset.sidebarSpot).toBe("update");

    await hear({ ready: null, available: null, progress: null, mode: "self", updated: null });
    expect(spot()).toBeNull();
    expect(host.firstElementChild).toBeNull();
  });
});

describe("spotFor while a download runs", () => {
  it("shows the download, not the download page, when main also names a manual install", async () => {
    const { spotFor } = await import("./SidebarSpot");
    const update = { ready: null, available: "0.2.37", progress: 0.07, mode: "notice", manual: { version: "0.2.37", url: "https://dusk.bot/download" } } as unknown as AppUpdateState;
    expect(spotFor(update, false, false)).toEqual({ kind: "downloading", version: "0.2.37", percent: 7 });
    expect(spotFor({ ...update, progress: null } as AppUpdateState, false, false).kind).toBe("manual");
  });
});
