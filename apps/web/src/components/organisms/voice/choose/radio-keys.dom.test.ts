// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { moveBetweenRadios } from "./radio-keys";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(createElement("div", { role: "radiogroup", onKeyDown: moveBetweenRadios },
    createElement("button", { role: "radio" }, "First"),
    createElement("input", { "aria-label": "Key" }),
    createElement("button", { role: "radio", disabled: true }, "Busy"),
    createElement("button", { role: "radio" }, "Middle"),
    createElement("button", { role: "radio" }, "Last"))));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const press = (key: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
const focused = () => document.activeElement?.textContent;

it("moves between the radios of a group with the arrow keys, past a disabled one and round the ends", () => {
  host.querySelector<HTMLElement>("button")!.focus();
  press("ArrowDown");
  expect(focused()).toBe("Middle");
  press("ArrowRight");
  expect(focused()).toBe("Last");
  press("ArrowDown");
  expect(focused()).toBe("First");
  press("ArrowUp");
  expect(focused()).toBe("Last");
  press("ArrowLeft");
  expect(focused()).toBe("Middle");
});

it("leaves the arrow keys to a text field inside the group", () => {
  const field = host.querySelector("input")!;
  field.focus();
  press("ArrowDown");
  expect(document.activeElement).toBe(field);
});
