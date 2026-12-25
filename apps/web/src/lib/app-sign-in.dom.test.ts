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
