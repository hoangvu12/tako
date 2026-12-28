// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { WORKSPACE_RESTORE_MARKER } from "@/lib/workspace-backup-client";
import { WorkspaceBackupRecovery } from "./WorkspaceBackupRecovery";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let replies: Array<[status: number, body: object]>;
let asked: string[];
const reload = vi.fn();
const desktop = (relaunch: (() => Promise<boolean>) | undefined) => { Object.assign(window, { takoDesktop: relaunch && { relaunch } }); };
const text = () => document.body.textContent!;
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label);
const press = (label: string) => act(async () => { button(label)!.click(); });
const start = async (...answers: typeof replies) => {
  replies = answers;
  await act(async () => root.render(createElement(WorkspaceBackupRecovery, null, "Normal app")));
};
const kept = () => ({ ...localStorage });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(WORKSPACE_RESTORE_MARKER, "stage-id");
  localStorage.setItem("tako-drafts", "old");
  localStorage.setItem("auth-token", "keep");
  asked = [];
  reload.mockReset();
  vi.spyOn(window.location, "reload").mockImplementation(reload);
  vi.stubGlobal("fetch", async (path: string) => {
    asked.push(path.split("/").at(-1)!);
    const [status, body] = replies.shift()!;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  desktop(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const WAITS = [200, { busy: true, pendingRestore: true }] as [number, object];
const DONE = [200, { busy: false, lastRestoreId: "stage-id" }] as [number, object];

it("asks nothing when nothing is being restored", async () => {
  localStorage.removeItem(WORKSPACE_RESTORE_MARKER);
  await start();
  expect(text()).toBe("Normal app");
  expect(asked).toEqual([]);
});

it("waits for the restart in a browser, and Retry then brings back this browser's drafts alone", async () => {
  await start(WAITS);
  expect(text()).toContain("restart the server process");
  expect(text()).not.toContain("Restart and restore");
  expect(text()).not.toContain("Continue without restoring drafts");
  expect(localStorage.getItem("tako-drafts")).toBe("old");
  replies = [DONE, [200, { clientState: { "tako-drafts": "restored" } }]];
  await press("Try again");
  expect(asked).toEqual(["status", "status", "client-state"]);
  expect(kept()).toEqual({ "tako-drafts": "restored", "auth-token": "keep" });
  expect(reload).toHaveBeenCalledOnce();
});

it("restarts the desktop app once and keeps the drafts until then", async () => {
  const relaunch = vi.fn(async () => true);
  desktop(relaunch);
  const before = kept();
  await start(WAITS);
  expect(button("Try again")).toBeUndefined();
  const restart = [...document.querySelectorAll("button")].find((one) => one.textContent!.includes("Restart and restore"))!;
  await act(async () => { restart.click(); restart.click(); });
  expect(relaunch).toHaveBeenCalledOnce();
  expect(restart.getAttribute("aria-busy")).toBe("true");
  expect(kept()).toEqual(before);
  expect(reload).not.toHaveBeenCalled();
});

it.each([["says no", async () => false], ["breaks", async () => { throw new Error("Fixture restart unavailable"); }]])("offers the restart again when the desktop app %s", async (_how, relaunch) => {
  desktop(relaunch);
  await start(WAITS);
  await press("Restart and restore");
  expect(text()).toContain("Could not restart Tako");
  expect(button("Restart and restore")!.disabled).toBe(false);
  expect(localStorage.getItem(WORKSPACE_RESTORE_MARKER)).toBe("stage-id");
});

it("leaves this browser's drafts alone when another restore was the one that ran", async () => {
  await start([200, { busy: false, lastRestoreId: "another-stage" }]);
  expect(text()).toBe("Normal app");
  expect(asked).toEqual(["status"]);
  expect(kept()).toEqual({ "tako-drafts": "old", "auth-token": "keep" });
});

it.each([401, 403, 500])("keeps everything after a %s, and goes on without the drafts only when told to", async (status) => {
  const before = kept();
  await start(DONE, [status, { error: "Fixture unavailable" }]);
  expect(text()).toContain("This does not undo the installation restore.");
  expect(text()).not.toContain("Normal app");
  expect(kept()).toEqual(before);
  expect(reload).not.toHaveBeenCalled();
  await press("Continue without restoring drafts");
  expect(kept()).toEqual({ "tako-drafts": "old", "auth-token": "keep" });
  expect(reload).toHaveBeenCalledOnce();
  expect(text()).not.toContain("Normal app");
});

it("stays where it is when the browser cannot forget the restore", async () => {
  await start([500, { error: "Fixture unavailable" }]);
  const full = { getItem: (key: string) => key, setItem: () => {}, removeItem: () => { throw new Error("Storage unavailable"); } };
  vi.stubGlobal("localStorage", full);
  await press("Continue without restoring drafts");
  expect(text()).toContain("Storage unavailable");
  expect(text()).not.toContain("Normal app");
  expect(reload).not.toHaveBeenCalled();
});
