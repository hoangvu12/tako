// @vitest-environment happy-dom
import { act, createElement, useState } from "react";
import { AnimatePresence } from "motion/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { Dialog } from "./Dialog";
import { Menu, MenuTrigger } from "./Menu";
import { pressEscape } from "@/testing/window-input";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let opener: HTMLButtonElement;

beforeEach(() => {
  opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const open = (field: object | null) => act(async () => root.render(createElement(Dialog, {
  title: "Invite someone", onClose: () => {}, children: field && createElement("input", { "aria-label": "Email", ...field }),
})));

it.each([["autoFocus", { autoFocus: true }], ["data-autofocus", { "data-autofocus": "" }]])("a window starts in the field that asks with %s, and gives focus back to its opener", async (_, field) => {
  await open(field);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Email");
  await act(async () => root.render(null));
  expect(document.activeElement).toBe(opener);
});

it("a window where nothing asks for focus takes it itself", async () => {
  await open({});
  expect(document.activeElement?.getAttribute("role")).toBe("dialog");
});

function MenuWithAWindow() {
  const [isOpen, setIsOpen] = useState(false);
  return createElement("div", null,
    createElement(Menu, { label: "You", rows: [{ key: "about", label: "About", onSelect: () => setIsOpen(true) }], children: createElement(MenuTrigger, { "aria-label": "You" }) }),
    createElement(AnimatePresence, null, isOpen && createElement(Dialog, { key: "about", title: "About", onClose: () => setIsOpen(false) })));
}

it("a window opened from a menu gives focus back to the menu's button", async () => {
  await act(async () => root.render(createElement(MenuWithAWindow)));
  const button = document.querySelector<HTMLElement>("[aria-label=You]")!;
  await act(async () => { button.focus(); button.click(); });
  await act(async () => document.querySelector<HTMLElement>("[role=menuitem]")!.click());
  await vi.waitFor(() => expect(document.querySelector("[role=dialog]")?.contains(document.activeElement)).toBe(true));
  await act(async () => pressEscape());
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
});
