// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { movedBy } from "@/testing/moved-by";
import { Sheet } from "./Sheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HEIGHT = 600;
let root: Root, opener: HTMLButtonElement;
let sheetTop: number;

beforeEach(() => {
  sheetTop = HEIGHT;
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => setTimeout(() => run(performance.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, HEIGHT));
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(function (this: HTMLElement, frames) {
    const end = setTimeout(() => {
      if (this.matches("[role='dialog']")) sheetTop = movedBy(String((frames as Keyframe[]).at(-1)!.transform)).y;
      act(() => animation.onfinish?.());
    }, 0);
    const animation = { commitStyles() {}, cancel: () => clearTimeout(end), onfinish: null as (() => void) | null };
    return animation as unknown as Animation;
  });
  opener = document.body.appendChild(document.createElement("button"));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const show = (open: boolean, onClose = () => {}) =>
  act(() => root.render(createElement(Sheet, { open, onClose, title: "Details", children: createElement("p", null, "body") })));
const dialog = () => document.querySelector<HTMLElement>("[role='dialog']");
const risen = () => vi.waitFor(() => expect(sheetTop).toBe(0));
const gone = () => vi.waitFor(() => expect(dialog()).toBeNull());

it("gives the focus back to what opened it once it has gone", async () => {
  opener.focus();
  show(true);
  await risen();
  expect(document.activeElement).toBe(dialog());
  show(false);
  await gone();
  expect(document.activeElement).toBe(opener);
});

function flickAway() {
  const finger = (type: string, y: number) => act(() => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    dialog()!.dispatchEvent(Object.assign(event, { touches: type === "touchend" ? [] : [{ clientX: 100, clientY: y }] }));
  });
  finger("touchstart", 50);
  finger("touchmove", 80);
  finger("touchmove", 50 + HEIGHT * 0.8);
  finger("touchend", 0);
}

it("comes back when the page refuses to close, and can be flicked away again", async () => {
  let busy = true, refused = 0;
  const onClose = () => { if (busy) refused++; else show(false, onClose); };
  show(true, onClose);
  await risen();
  flickAway();
  await vi.waitFor(() => expect(refused).toBe(1));
  await risen();
  busy = false;
  flickAway();
  await gone();
});

it("leaves the focus where the person put it while the sheet was going", async () => {
  const field = document.body.appendChild(document.createElement("input"));
  opener.focus();
  show(true);
  await risen();
  show(false);
  field.focus();
  await gone();
  expect(document.activeElement).toBe(field);
});
