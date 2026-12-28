// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useReferenceFiles } from "@/state/server-data/reference-files";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { forgetAnswers(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function Files({ query, folder }: { query: string | null; folder?: string }) {
  return createElement("ul", null, useReferenceFiles("t1", query, folder).files.map((file) => createElement("li", { key: file.path }, file.name)));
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

it("has the files at once when @ is typed again, asks nothing then, and forgets what typed letters found", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => { asked.push(path.split("?")[1]!); return Response.json({ files: [{ path: "/w/a.txt", name: "a.txt" }] }); });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const type = (query: string | null) => act(async () => root.render(createElement(Files, { query })));
  const pause = () => act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  await type("");
  await pause();
  expect(host.textContent).toBe("a.txt");
  await type(null);
  expect(host.textContent).toBe("");
  await type("");
  expect(host.textContent).toBe("a.txt");
  await pause();
  expect(asked).toEqual(["q="]);
  for (const query of ["a", null, "a"]) { await type(query); await pause(); }
  expect(asked).toEqual(["q=", "q=a", "q=a"]);
  await act(async () => root.unmount());
});

it("asks for the files of the new folder at the next @ after the bot was given another one", async () => {
  let names = ["old.txt"];
  vi.stubGlobal("fetch", async () => Response.json({ files: names.map((name) => ({ path: `/w/${name}`, name })) }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const type = async (query: string | null, folder: string) => {
    await act(async () => root.render(createElement(Files, { query, folder })));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
  };
  await type("", "/one");
  expect(host.textContent).toBe("old.txt");
  await type(null, "/one");
  names = ["new.txt"];
  await type("", "/two");
  expect(host.textContent).toBe("new.txt");
  await act(async () => root.unmount());
});
