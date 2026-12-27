// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { useMemorySaves, type MemorySaves } from "./bot-memory";

afterEach(() => { vi.unstubAllGlobals(); });

it("forgets more than ten thousand memories by sending them in parts of at most ten thousand that name each one once", async () => {
  const asked: string[][] = [];
  vi.stubGlobal("fetch", async (_input: unknown, init?: RequestInit) => {
    const { ids } = JSON.parse(String(init!.body)) as { ids: string[] };
    asked.push(ids);
    return new Response(JSON.stringify({ forgotten: ids.length }), { status: 200, headers: { "content-type": "application/json" } });
  });
  const ids = Array.from({ length: 25_001 }, (_, n) => `m${n}`);
  let saves: MemorySaves;
  const Page = () => { saves = useMemorySaves("scout"); return null; };
  const root = createRoot(document.createElement("div"));
  flushSync(() => root.render(createElement(Page)));

  await saves!.forgetMany(ids);

  expect(asked.map((part) => part.length)).toEqual([10_000, 10_000, 5_001]);
  expect(asked.flat()).toEqual(ids);
  root.unmount();
});
