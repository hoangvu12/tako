// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { Sheet } from "./Sheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HEIGHT = 600;
let root: Root, opener: HTMLButtonElement;
let slides: Array<{ to: string; land: () => void }>;

beforeEach(() => {
  slides = [];
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => setTimeout(() => run(performance.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, HEIGHT));
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (this: HTMLElement, frames) {
    const animation = { commitStyles() {}, cancel() {}, onfinish: null as (() => void) | null };
    if (this.matches("[role='dialog']")) slides.push({ to: String((frames as Keyframe[]).at(-1)!.transform), land: () => animation.onfinish?.() });
    return animation as unknown as Animation;
  });
  opener = document.body.appendChild(document.createElement("button"));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const show = async (open: boolean, onClose = () => {}) => {
  act(() => root.render(createElement(Sheet, { open, onClose, title: "Details", children: createElement("p", null, "body") })));
  await settle();
};
const dialog = () => document.querySelector<HTMLElement>("[role='dialog']");

it("gives the focus back to what opened it once it has gone", async () => {
  opener.focus();
  await show(true);
  expect(document.activeElement).toBe(dialog());
  await show(false);
  act(() => slides.at(-1)!.land());
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(opener);
});

it("leaves the focus where the person put it while the sheet was going", async () => {
  const field = document.body.appendChild(document.createElement("input"));
  opener.focus();
  await show(true);
  await show(false);
  field.focus();
  act(() => slides.at(-1)!.land());
  expect(document.activeElement).toBe(field);
});
