// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { useComputerStill } from "./use-computer-still";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function Card({ wanted }: { wanted: boolean }) {
  const picture = useComputerStill({ id: "ada", threadId: "t1" }, { wanted, change: "step-1", running: false, pageIsShown: false });
  return createElement("img", { alt: picture ?? "none" });
}

it("shows a picture after the first one failed while the card was out of view and back", async () => {
  let failFirst!: () => void;
  let asked = 0;
  vi.stubGlobal("fetch", () => ++asked === 1
    ? new Promise((_resolve, reject) => { failFirst = () => reject(new TypeError("offline")); })
    : Promise.resolve(Response.json({ picture: "the screen" })));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = (wanted: boolean) => act(async () => { root.render(createElement(Card, { wanted })); });
  const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  await show(true);
  await later(0);
  await show(false);
  await show(true);
  await act(async () => failFirst());
  await later(60_000);
  expect(host.querySelector("img")!.alt).toBe("the screen");
  await act(async () => root.unmount());
});
