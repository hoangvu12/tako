// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { SPLIT_MIN_WIDTH, useSplitView } from "./split";

let wide = false;
const listeners = new Set<() => void>();
vi.stubGlobal("matchMedia", (query: string) => ({
  get matches() { return query.includes(`${SPLIT_MIN_WIDTH}px`) && wide; },
  addEventListener: (_: string, fn: () => void) => listeners.add(fn),
  removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
}));

function mount(): { split: () => boolean; unmount: () => void } {
  let seen = false;
  const Probe = () => { seen = useSplitView(); return null; };
  const host = document.createElement("div");
  const root = createRoot(host);
  flushSync(() => root.render(createElement(Probe)));
  return { split: () => seen, unmount: () => flushSync(() => root.unmount()) };
}

afterEach(() => {
  wide = false;
  delete document.documentElement.dataset.foldable;
  delete document.documentElement.dataset.split;
});

describe("useSplitView", () => {
  it("never splits a phone or iPad, however wide", () => {
    wide = true;
    const view = mount();
    expect(view.split()).toBe(false);
    expect(document.documentElement.dataset.split).toBeUndefined();
    view.unmount();
  });


});
