// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { appName, useAppCards } from "./TraceIcon";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });

function Trace() {
  return createElement("p", null, appName("gcal", useAppCards()));
}

it("names apps again in the next trace after the list of apps failed once", async () => {
  const listing = { id: "gcal", label: "Google Calendar", about: "", categories: [], ways: [], actions: 1 };
  let isDown = true, asked = 0;
  vi.stubGlobal("fetch", async () => {
    asked += 1;
    return isDown ? new Response("{}", { status: 500 }) : new Response(JSON.stringify([listing]), { headers: { "content-type": "application/json" } });
  });
  const open = (key: string) => act(async () => root.render(createElement(Trace, { key })));
  await open("first");
  await see(() => expect(asked).toBe(1));
  expect(host.textContent).toBe("Gcal");
  isDown = false;
  await open("second");
  await see(() => expect(host.textContent).toBe("Google Calendar"));
});
