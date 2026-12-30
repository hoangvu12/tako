// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useSettleFold } from "./settle-fold";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Run = { el: HTMLElement; keyframes: Keyframe[]; options: KeyframeAnimationOptions; onfinish: (() => void) | null; oncancel: (() => void) | null };
let runs: Run[] = [];
let root: Root;
let host: HTMLDivElement;

function Card({ settled }: { settled: boolean }) {
  const fold = useSettleFold<HTMLDivElement>(settled);
  return createElement("div", { ref: fold },
    settled
      ? createElement("div", { key: "row", "data-row": "" }, createElement("span", null, "Secrets"), createElement("span", { "data-settled-summary": "" }, "Saved · OpenAI API key"))
      : createElement("div", { key: "open", "data-open": "" }, createElement("input", { type: "password", "aria-label": "OpenAI API key" })));
}
const draw = (settled: boolean) => act(() => root.render(createElement(Card, { settled })));
const reduce = (on: boolean) => vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
  matches: on && query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {},
}) as unknown as MediaQueryList);
const runOn = (el: Element | null) => runs.filter((run) => run.el === el);

beforeEach(() => {
  runs = [];
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (this: HTMLElement, keyframes, options) {
    const run: Run = { el: this, keyframes: keyframes as Keyframe[], options: options as KeyframeAnimationOptions, onfinish: null, oncancel: null };
    runs.push(run);
    return run as unknown as Animation;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("a secrets card settling", () => {
  it("folds the open card into its row and takes it away once the fold ends", () => {
    reduce(false);
    draw(false);
    draw(true);
    const wrapper = host.firstElementChild as HTMLElement;
    const ghost = wrapper.querySelector<HTMLElement>("[data-open]");
    expect(ghost, "the open card stays over the row until the fold is over").not.toBeNull();
    expect(ghost!.getAttribute("aria-hidden")).toBe("true");
    expect(wrapper.querySelector("[data-row]")).not.toBeNull();
    expect(runOn(ghost)).toHaveLength(1);
    expect(runOn(wrapper.querySelector("[data-settled-summary]"))).toHaveLength(1);

    act(() => runOn(wrapper)[0]!.onfinish!());
    expect(wrapper.querySelector("[data-open]")).toBeNull();
    expect(wrapper.style.position).toBe("");
  });

  it("starts from the height the card grew to while it was open, not from the one it was first drawn with", () => {
    let height = 200, grown!: () => void;
    vi.stubGlobal("ResizeObserver", class { constructor(tell: () => void) { grown = tell; } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => height);
    reduce(false);
    draw(false);
    height = 260;
    grown();
    draw(true);
    expect(runOn(host.firstElementChild)[0]!.keyframes[0]!.height).toBe("260px");
    vi.unstubAllGlobals();
  });

  it("keeps no card behind whose live picture ended with it", () => {
    reduce(false);
    draw(false);
    host.querySelector("[data-open]")!.appendChild(document.createElement("div")).setAttribute("data-sign-in-live", "");
    draw(true);
    expect(host.querySelector("[data-open]")).toBeNull();
    expect(runOn(host.firstElementChild)).toHaveLength(1);
  });

  it("only fades the summary in under reduced motion, keeping no card behind", () => {
    reduce(true);
    draw(false);
    draw(true);
    const wrapper = host.firstElementChild as HTMLElement;
    expect(wrapper.querySelector("[data-open]")).toBeNull();
    expect(runs.map((run) => run.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
    expect(runs[0]!.el.hasAttribute("data-settled-summary")).toBe(true);
  });

  it("stays still for a card that was already settled when it mounted", () => {
    reduce(false);
    draw(true);
    expect(runs).toHaveLength(0);
  });
});
