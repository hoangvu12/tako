// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { setSendKey } from "@/lib/send-key";

import { KeyboardShortcutsModal } from "./KeyboardShortcutsModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => { root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  setSendKey("enter");
});

const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const show = (open: boolean) => act(async () => root.render(createElement(KeyboardShortcutsModal, { open, onClose: () => {} })));
const keys = (description: string) => [...dialog()!.querySelectorAll("span")].find((name) => name.textContent === description)!.parentElement!.querySelectorAll("kbd");

describe("KeyboardShortcutsModal", () => {
  it("is titled, closes from its corner and shows every group at once", async () => {
    await show(true);
    expect(dialog()!.querySelector("h2")?.textContent).toMatch(/keyboard shortcuts/i);
    expect(dialog()!.querySelector("button[aria-label=Close]")).not.toBeNull();
    expect([...dialog()!.querySelectorAll("section")].map((group) => group.getAttribute("aria-label"))).toEqual(expect.arrayContaining(["Navigation", "Calls"]));
  });

  it.each([
    ["enter", ["Enter"], ["Shift", "Enter"]],
    ["shift-enter", ["Shift", "Enter"], ["Enter"]],
    ["mod-enter", ["Ctrl", "Enter"], ["Enter"]],
  ] as const)("shows the send key chosen in Settings (%s)", async (sendKey, send, newLine) => {
    setSendKey(sendKey);
    await show(true);
    expect([...keys("Send message")].map((key) => key.textContent)).toEqual(send);
    expect([...keys("New line")].map((key) => key.textContent)).toEqual(newLine);
  });

  it("does not render when closed", async () => {
    await show(false);
    expect(dialog()).toBeNull();
  });
});
