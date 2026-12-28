// @vitest-environment happy-dom
import { act, createElement, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { Dropdown } from "./Dropdown";
import { Menu, MenuTrigger } from "./Menu";
import { Popover } from "./Popover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const pageCloses = vi.fn();
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const trigger = () => document.querySelector<HTMLElement>("[data-page] button")!;
const open = async (page: ReactNode) => {
  await act(async () => root.render(createElement("div", { "data-page": "", onKeyDown: (event: { key: string }) => { if (event.key === "Escape") pageCloses(); } }, page)));
  await act(async () => { trigger().focus(); trigger().click(); });
  await settle();
};
const escape = async () => {
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
  await settle();
};

beforeEach(() => {
  pageCloses.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

function Card({ role }: { role?: "toolbar" }) {
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return [
    createElement("button", { key: "button", ref: button, onClick: () => setShown(true) }, "Open"),
    createElement(Popover, { key: "card", open: shown, onClose: () => setShown(false), anchor: button, label: "Card", initialFocus: "content", role, children: createElement("button", null, "Inside") }),
  ];
}

const POPUPS: Record<string, () => ReactNode> = {
  "a menu": () => createElement(Menu, { label: "Actions", rows: [{ key: "one", label: "One" }], children: createElement(MenuTrigger, null, "Open") }),
  "a dropdown": () => createElement(Dropdown, { label: "Pick", value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], onValueChange: () => {} }),
  "a popover": () => createElement(Card),
};

it.each(Object.entries(POPUPS))("Escape closes %s and leaves the page behind it open", async (_, popup) => {
  await open(popup());
  expect(trigger().getAttribute("aria-expanded") === "true" || document.querySelector("[role=dialog]")).toBeTruthy();
  await escape();
  expect(pageCloses).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(document.querySelector("[role=dialog], [role=menu], [aria-expanded=true]")).toBeNull());
});

const beside = vi.fn();
const pressBeside = async (popup: ReactNode) => {
  await open([createElement("span", { key: "popup" }, popup), createElement("a", { key: "beside", id: "beside", onClick: beside }, "Another row")]);
  const target = document.querySelector("#beside")!;
  await act(async () => {
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType: "mouse", button: 0 }));
    target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerType: "mouse", button: 0 }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  });
  await settle();
};

it.each(["a menu", "a dropdown"])("a press beside %s closes it and does nothing else", async (name) => {
  beside.mockClear();
  await pressBeside(POPUPS[name]!());
  await vi.waitFor(() => expect(trigger().getAttribute("aria-expanded")).toBe("false"));
  expect(beside).not.toHaveBeenCalled();
});

it("a dropdown saves nothing for a letter typed while its list is closed, and the row Enter is pressed on in the open list", async () => {
  const saved = vi.fn();
  await act(async () => root.render(createElement("div", { "data-page": "" }, createElement(Dropdown, { label: "Mode", value: "auto", options: [{ value: "auto", label: "Auto" }, { value: "full", label: "Full access" }], onValueChange: saved }))));
  const type = async (key: string) => { await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); }); await settle(); };
  await act(async () => trigger().focus());
  await type("f");
  await type("Enter");
  expect(saved).not.toHaveBeenCalled();
  if (trigger().getAttribute("aria-expanded") !== "true") await act(async () => trigger().click());
  await settle();
  await type("f");
  await type("Enter");
  expect(saved).toHaveBeenCalledExactlyOnceWith("full");
});

it("a popover says what it is when it isn't a dialog", async () => {
  await open(createElement(Card, { role: "toolbar" }));
  expect(document.querySelector("[role=toolbar]")?.getAttribute("aria-label")).toBe("Card");
});
