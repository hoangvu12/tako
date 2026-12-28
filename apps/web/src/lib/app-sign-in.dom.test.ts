// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { THIS_DEVICE } from "./device-facts";
import { cancelAppSignIn, startAppSignIn, useAppSignIn } from "./app-sign-in";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cancelAppSignIn(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function Screen() {
  const flow = useAppSignIn();
  return createElement("p", null, flow ? `${flow.request.app}: ${flow.step}` : "none");
}

it("leaves a newer sign-in and its window alone when the one before it fails late", async () => {
  let failFirst!: () => void;
  vi.stubGlobal("fetch", (path: string) => path.includes("/apps/slack/")
    ? new Promise((_resolve, reject) => { failFirst = () => reject(new TypeError("offline")); })
    : Promise.resolve(Response.json(path.includes("/apps/") ? { handle: "h2", url: "https://accounts.example/sign-in", page: "/connect" } : { status: "waiting" })));
  const page = { closed: false, close() { this.closed = true; }, location: { replace: vi.fn() } };
  vi.stubGlobal("open", () => { page.closed = false; return page; });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(createElement(Screen)));
  let first!: Promise<boolean>;
  await act(async () => { first = startAppSignIn({ app: "slack" }, THIS_DEVICE); });
  await act(async () => { await startAppSignIn({ app: "gmail" }, THIS_DEVICE); });
  expect(host.textContent).toBe("gmail: waiting");
  await act(async () => { failFirst(); await first; });
  expect(host.textContent).toBe("gmail: waiting");
  expect(page.closed).toBe(false);
  await act(async () => root.unmount());
});

async function openedPage(server = "s1") {
  vi.resetModules();
  (await import("./page-server")).notePageServer(server);
  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const signIn = await import("./app-sign-in");
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const Refused = () => createElement("p", null, signIn.useNotAllowedApps().join(", "));
  await act(async () => root.render(createElement(Refused)));
  return { signIn, act, shown: () => host.textContent, close: () => act(async () => root.unmount()) };
}

it("still knows after a reload which apps the company did not allow", async () => {
  vi.stubGlobal("fetch", (path: string) => Promise.resolve(Response.json(path.includes("/apps/")
    ? { handle: "h1", url: "https://accounts.example/sign-in", page: "/connect" }
    : { status: "connected", accounts: [{ id: "a1" }], notAllowed: ["googledrive"] })));
  vi.stubGlobal("open", () => ({ closed: false, close() {}, location: { replace: vi.fn() } }));
  const before = await openedPage();
  await before.act(async () => { await before.signIn.startAppSignIn({ app: "gmail", also: ["googledrive"] }, THIS_DEVICE); });
  await before.act(async () => { before.signIn.sendAppSignInAddress("https://back.example/?code=1"); await vi.advanceTimersByTimeAsync(0); });
  expect(before.shown()).toBe("googledrive");
  await before.close();
  const after = await openedPage();
  expect(after.shown()).toBe("googledrive");
  await after.close();
  const elsewhere = await openedPage("s2");
  expect(elsewhere.shown()).toBe("");
  await elsewhere.close();
});
