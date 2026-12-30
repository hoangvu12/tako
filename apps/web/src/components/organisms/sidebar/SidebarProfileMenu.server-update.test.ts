// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { setLocale } from "@/lib/i18n";
import type { ServerUpdateCheck } from "@/lib/server-update";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useServerUpdateItem } from "./use-server-update-item";

const MINUTE_MS = 60_000;
const npmServer: ServerUpdateCheck = {
  current: "0.1.116", install: "npm", latest: "0.1.127", available: true, command: "tako update", restart: true,
};
let answer: ServerUpdateCheck | "unreachable", timesAsked: number, root: Root;
let entry: ReturnType<typeof useServerUpdateItem>;

function UpdateRow({ isOwnPage }: { isOwnPage?: boolean }) {
  entry = useServerUpdateItem({ isOwnPage });
  return null;
}
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(page: object = {}, isOwnPage = false) {
  root = createRoot(document.createElement("div"));
  Object.assign(window, { takoDesktop: undefined, ...page });
  await act(async () => root.render(createElement(UpdateRow, { isOwnPage })));
  await later(0);
}
const close = () => act(async () => root.unmount());
const press = () => act(async () => { entry.item.onSelect(); await vi.advanceTimersByTimeAsync(0); });
const row = () => ({ label: entry.item.label, note: entry.detail, dot: entry.item.dot });
async function checkedRow(page: object) {
  await open(page);
  await press();
  const shown = row();
  await close();
  return shown;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setLocale("en");
  forgetAnswers();
  [answer, timesAsked] = [npmServer, 0];
  vi.stubGlobal("fetch", async (path: string) => {
    if (path !== "/api/updates/check") return Response.json({});
    timesAsked += 1;
    return answer === "unreachable" ? Response.json({ error: "Could not check for updates" }, { status: 502 }) : Response.json(answer);
  });
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL("https://bots.example.test/");
});
afterEach(() => {
  Object.assign(window, { takoDesktop: undefined });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("in the app on another server, says the update is that server's, for whoever runs it", async () => {
  const workspaces = { state: vi.fn(async () => ({ local: false, name: "Office Mac", origin: "https://bots.example.test" })) };
  expect(await checkedRow({ takoDesktop: { app: { version: "0.1.127", ownPage: false }, workspaces } })).toEqual({
    label: "Office Mac can update to 0.1.127",
    note: "Whoever runs that server updates it with: tako update, then restarts it",
    dot: "accent",
  });
});

it("names the server by its address until the app says its saved name", async () => {
  const workspaces = { state: vi.fn(() => new Promise(() => {})) };
  expect((await checkedRow({ takoDesktop: { app: { version: "0.1.127", ownPage: false }, workspaces } })).label)
    .toBe("bots.example.test can update to 0.1.127");
});

it("keeps today's row in a browser on that server and in the app on this computer", async () => {
  const today = {
    label: "Version 0.1.127 available (release notes)",
    note: "Update with: tako update, then restart the app",
    dot: "accent",
  };
  expect(await checkedRow({})).toEqual(today);
  expect(await checkedRow({ takoDesktop: { app: { version: "0.1.127", ownPage: true } } })).toEqual(today);
});

const heldDesktop: ServerUpdateCheck = { current: "0.2.32", install: "desktop", latest: "0.2.33", available: true, releaseUrl: "https://tako.example/download" };

it("in a mac app that installs its own updates, checks through that updater and never points at the download page", async () => {
  answer = heldDesktop;
  const appUpdate = { state: vi.fn(async () => ({ ready: null, available: null, manual: null, mode: "self" })), download: vi.fn(async () => null), onState: () => () => {}, restart: vi.fn() };
  const row = await checkedRow({ takoDesktop: { app: { version: "0.2.32", ownPage: true }, appUpdate } });
  expect(appUpdate.download).toHaveBeenCalledOnce();
  expect(timesAsked).toBe(0);
  expect(row.label).toBe("You're up to date");
  expect(row.note ?? "").not.toMatch(/tako\.example/);
});

it("leaves a found update to the app's own updater rather than a download link", async () => {
  answer = heldDesktop;
  const appUpdate = { state: vi.fn(async () => ({ ready: "0.2.33", available: "0.2.33", manual: null, mode: "self" })), download: vi.fn(async () => "0.2.33"), onState: () => () => {}, restart: vi.fn() };
  const row = await checkedRow({ takoDesktop: { app: { version: "0.2.32", ownPage: true }, appUpdate } });
  expect(row).toEqual({ label: "Check for updates", note: undefined, dot: undefined });
});

it("keeps the server's download link where the app can't install its own update (a .deb)", async () => {
  answer = heldDesktop;
  const appUpdate = { state: vi.fn(async () => ({ ready: null, mode: "notice" })), download: vi.fn(async () => null), onState: () => () => {}, restart: vi.fn() };
  const row = await checkedRow({ takoDesktop: { app: { version: "0.2.32", ownPage: true }, appUpdate } });
  expect(appUpdate.download).not.toHaveBeenCalled();
  expect(row.note).toBe("Download it from tako.example/download");
});

it("says it is up to date for three seconds, then offers to check again", async () => {
  answer = { current: "0.1.127", install: "npm", latest: "0.1.127", available: false };
  await open();
  await press();
  expect(row().label).toBe("You're up to date");
  await later(3_000);
  expect(row().label).toBe("Check for updates");
  await press();
  expect(row().label).toBe("You're up to date");
  await close();
});

it("answers a check at once within the hour the server looks once in, and asks again after it", async () => {
  await checkedRow({});
  await later(59 * MINUTE_MS);
  expect((await checkedRow({})).label).toBe("Version 0.1.127 available (release notes)");
  expect(timesAsked).toBe(1);
  await later(2 * MINUTE_MS);
  await checkedRow({});
  expect(timesAsked).toBe(2);
});

it("says a check failed, and finds the update on the next try", async () => {
  answer = "unreachable";
  await open();
  await press();
  expect(row()).toMatchObject({ label: "Couldn't check for updates. Try again.", dot: "danger" });
  answer = npmServer;
  await press();
  expect(row().label).toBe("Version 0.1.127 available (release notes)");
  await close();
});

it("asks nothing before the person checks", async () => {
  await open();
  await later(5 * MINUTE_MS);
  expect(timesAsked).toBe(0);
  await close();
});

it("on its own page says at once what is out, keeps saying it is up to date, and asks nothing when opened again", async () => {
  answer = { current: "0.1.127", install: "npm", latest: "0.1.127", available: false };
  await open({}, true);
  expect(row().label).toBe("You're up to date");
  await later(MINUTE_MS);
  expect(row().label).toBe("You're up to date");
  await close();
  await open({}, true);
  expect(row().label).toBe("You're up to date");
  expect(timesAsked).toBe(1);
  await close();
});

it("in the app on this computer, says that its own check failed instead of calling it up to date", async () => {
  const idle = { mode: "self", ready: null, available: null, manual: null, failed: false };
  let state = idle;
  const appUpdate = { state: async () => state, download: async () => { state = { ...idle, failed: true }; } };
  expect(await checkedRow({ takoDesktop: { app: { version: "0.1.127", ownPage: true }, appUpdate } })).toEqual({ label: "Couldn't check for updates. Try again.", note: undefined, dot: "danger" });
});
