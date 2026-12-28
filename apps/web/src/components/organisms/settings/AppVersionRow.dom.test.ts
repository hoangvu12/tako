// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { AppUpdateState } from "../../../../../desktop/app-update.mjs";
import { AppVersionRow } from "./AppVersionRow";
import { SidebarSpot } from "@/components/organisms/sidebar/SidebarSpot";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tell: (state: AppUpdateState) => void = () => {};
let now: AppUpdateState;
let found: string | null;
const bridge = {
  state: vi.fn(async () => now),
  restart: vi.fn(async () => true),
  download: vi.fn(async () => found),
  seen: vi.fn(async () => {}),
  open: vi.fn(async () => true),
  move: vi.fn(async () => true),
  onState: vi.fn((cb: (state: AppUpdateState) => void) => { tell = cb; return () => {}; }),
};
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  now = { ready: null, available: null, progress: null, mode: "self" };
  found = null;
  window.takoDesktop = { app: { version: "0.2.26", ownPage: true }, appUpdate: bridge } as unknown as typeof window.takoDesktop;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); delete (window as { takoDesktop?: unknown }).takoDesktop; });

const row = () => host.querySelector<HTMLElement>("[data-settings-open='app-update']");
const button = () => row()?.querySelector("button");
const mount = async () => { await act(async () => { root.render(createElement(AppVersionRow, { fallback: createElement("p", { "data-fallback": "" }) })); }); };
const hear = async (state: AppUpdateState) => { await act(async () => { tell(state); }); };

it("has its row in place before the updater answers, and shows what it last knew at once when opened again", async () => {
  let answer: (state: AppUpdateState) => void = () => {};
  bridge.state.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  await mount();
  expect(row()).not.toBeNull();
  await act(async () => answer({ ready: "0.2.28", mode: "self" }));
  expect(row()?.textContent).toContain("Restart to update");
  await act(async () => root.render(null));
  bridge.state.mockImplementationOnce(() => new Promise(() => {}));
  await mount();
  expect(row()?.textContent).toContain("Restart to update");
});

it("a check always answers: checking, then the latest", async () => {
  await mount();
  expect(row()?.textContent).toContain("Check for updates");
  let finish: (v: string | null) => void = () => {};
  bridge.download.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { button()?.click(); });
  expect(row()?.textContent).toContain("Checking…");
  expect(button()?.disabled).toBe(true);
  await hear({ ...now, checking: false, failed: false });
  await act(async () => { finish(null); });
  expect(row()?.textContent).toContain("You're on the latest version");
});

it("a failed check says so", async () => {
  await mount();
  await act(async () => { button()?.click(); });
  await hear({ ...now, checking: false, failed: true });
  expect(row()?.textContent).toContain("Couldn't check for updates");
});

it("a found update downloads, then offers the restart", async () => {
  await mount();
  await hear({ ...now, available: "0.2.13", progress: 0.4, checking: true });
  expect(row()?.textContent).toContain("Downloading 0.2.13 · 40%");
  await hear({ ...now, ready: "0.2.13", available: "0.2.13", progress: null });
  expect(row()?.textContent).toContain("Restart to update");
  await act(async () => { button()?.click(); });
  expect(bridge.restart).toHaveBeenCalledOnce();
});

it("a source checkout says it's a dev build, with nothing to check", async () => {
  now = { ready: null, mode: "dev" };
  await mount();
  expect(row()).toBeNull();
  expect(host.textContent).toContain("dev build");
  expect(host.textContent).toContain("updates when the checkout does");
});

it("Windows and Linux keep the server's row", async () => {
  now = { ready: null, mode: "notice" };
  await mount();
  expect(host.querySelector("[data-fallback]")).not.toBeNull();
});

it("the sidebar shows no line after the app updated, and marks it seen", async () => {
  now = { ready: null, mode: "self", updated: "0.2.13" };
  await act(async () => { root.render(createElement(SidebarSpot, { bridge })); });
  expect(host.textContent).not.toContain("0.2.13");
  expect(bridge.seen).toHaveBeenCalledOnce();
});

it("keeps the linked workspace's own update row, with the app's own beside it", async () => {
  vi.stubGlobal("takoDesktop", { app: { ownPage: false }, appUpdate: bridge });
  try {
    await act(async () => { root.render(createElement(AppVersionRow, { fallback: createElement("p", { "data-fallback": "" }) })); });
    expect(host.querySelector("[data-fallback]")).not.toBeNull();
    expect(row()?.textContent).toContain("Check for updates");
  } finally { vi.unstubAllGlobals(); }
});

it("an update the app can't install itself offers the download, never the latest version", async () => {
  await mount();
  await hear({ ...now, available: "0.2.32", manual: { version: "0.2.32", url: "https://tako.example/download" } });
  expect(row()?.textContent).toContain("Download 0.2.32");
  expect(row()?.textContent).not.toContain("latest");
  await act(async () => { button()?.click(); });
  expect(bridge.open).toHaveBeenCalledTimes(1);
  expect(bridge.download).not.toHaveBeenCalled();
});

it("an app run from Downloads offers Move to Applications", async () => {
  await mount();
  await hear({ ...now, available: "0.2.32", blocked: "move" });
  expect(row()?.textContent).toContain("Move to Applications");
  await act(async () => { button()?.click(); });
  expect(bridge.move).toHaveBeenCalledTimes(1);
});

it("a dropped download says it is retrying", async () => {
  await mount();
  await hear({ ...now, available: "0.2.32", progress: 0.3, retrying: true });
  expect(row()?.textContent).toContain("Retrying download");
});

it("on another server's page (a place, or this app as a client of one) the app's own update has its row, beside the server's", async () => {
  window.takoDesktop = { app: { version: "0.2.26", ownPage: false }, appUpdate: bridge } as unknown as typeof window.takoDesktop;
  try {
    now = { ready: "0.2.28", available: "0.2.28", progress: 1, mode: "self" };
    await act(async () => { root.render(createElement(AppVersionRow, { fallback: createElement("p", { "data-fallback": "" }, "Server 0.2.28") })); });
    expect(row()?.textContent).toContain("Tako app 0.2.26");
    expect(row()?.textContent).toContain("Restart to update");
    expect(host.querySelector("[data-fallback]")?.textContent).toBe("Server 0.2.28");
    await act(async () => { button()?.click(); });
    expect(bridge.restart).toHaveBeenCalledTimes(1);
  } finally {
    delete (window as { takoDesktop?: unknown }).takoDesktop;
  }
});

it("finds the app's updater on another server's page, which main hands it to", async () => {
  window.takoDesktop = { app: { version: "0.2.26", ownPage: false }, appUpdate: bridge } as unknown as typeof window.takoDesktop;
  try {
    now = { ready: "0.2.28", mode: "self" };
    await act(async () => { root.render(createElement(AppVersionRow, { fallback: createElement("p", { "data-fallback": "" }) })); });
    expect(row()?.textContent).toContain("Restart to update");
    expect(row()?.textContent).toContain("Tako app 0.2.26");
  } finally {
    delete (window as { takoDesktop?: unknown }).takoDesktop;
  }
});
