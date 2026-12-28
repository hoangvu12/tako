// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { useRelativeNow } from "./use-relative-now";

const START = Date.UTC(2026, 8, 25, 12);
const page = document.createElement("div");
let visibility: DocumentVisibilityState = "visible";
let root = createRoot(page);

function Clock() { return String(useRelativeNow()); }
const shown = () => Number(page.textContent);
const wait = (ms: number) => flushSync(() => { vi.advanceTimersByTime(ms); });
function turn(next: DocumentVisibilityState) {
  visibility = next;
  flushSync(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  root = createRoot(page);
  flushSync(() => root.render(createElement(Clock)));
});
afterEach(() => { flushSync(() => root.unmount()); vi.useRealTimers(); });

it("starts at the time of day and moves on every 30 seconds", () => {
  expect(shown()).toBe(START);
  wait(29_000);
  expect(shown()).toBe(START);
  wait(1_000);
  expect(shown()).toBe(START + 30_000);
});

it("stands still while the window is hidden and is right the moment it shows again", () => {
  turn("hidden");
  wait(100_000);
  expect(shown()).toBe(START);
  turn("visible");
  expect(shown()).toBe(START + 100_000);
});

it("leaves no timer behind", () => {
  flushSync(() => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
});
