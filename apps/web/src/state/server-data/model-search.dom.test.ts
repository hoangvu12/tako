// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { useModelSearch } from "./model-companies";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("asks once for a word typed letter by letter, and an answer without a list of hits reads as no matches", async () => {
  vi.useFakeTimers();
  const asked: string[] = [], answers: object[] = [{}, { hits: null }, { error: "x" }];
  vi.stubGlobal("fetch", async (url: string) => { asked.push(url); return Response.json(answers.shift()); });
  let seen: unknown = "unset";
  const Probe = ({ query }: { query: string }) => { seen = useModelSearch(query); return null; };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const type = (query: string) => act(async () => root.render(createElement(Probe, { query })));
  for (const word of ["gpt", "claude", "gem"]) {
    for (let letters = 1; letters <= word.length; letters++) await type(word.slice(0, letters));
    expect(seen).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(seen).toEqual([]);
  }
  expect(asked.map((url) => url.split("?q=")[1])).toEqual(["gpt", "claude", "gem"]);
  await act(async () => root.unmount());
});
