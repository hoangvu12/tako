// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { useReferenceFiles } from "./mention-refs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function Files({ query }: { query: string }) {
  return createElement("ul", null, useReferenceFiles("t1", query).map((file) => createElement("li", { key: file.path }, file.name)));
}

it("keeps the files on the list when typing on cuts the search for the last letters short", async () => {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => path.endsWith("q=su")
    ? Promise.resolve(Response.json({ files: [{ path: "/w/supplier.txt", name: "supplier.txt" }] }))
    : new Promise((_resolve, reject) => { init.signal!.addEventListener("abort", () => reject(new DOMException("cut short", "AbortError"))); }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const type = async (query: string) => {
    await act(async () => root.render(createElement(Files, { query })));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  };
  await type("su");
  expect(host.textContent).toBe("supplier.txt");
  await type("sup");
  await type("supp");
  expect(host.textContent).toBe("supplier.txt");
  await act(async () => root.unmount());
});
