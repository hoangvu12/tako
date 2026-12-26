// @vitest-environment happy-dom
import { createElement, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { useModalDialog } from "./use-modal-dialog";

function Dialog({ onClose = () => {} }: { onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, onClose);
  return createElement("div", { ref, role: "dialog", tabIndex: -1 },
    createElement("button", { type: "button" }, "Close"),
    createElement("a", { href: "https://example.com/source" }, "Source"),
    createElement("a", null, "Not a link"),
    createElement("button", { type: "button", hidden: true }, "Hidden"),
    createElement("div", { inert: true }, createElement("button", { type: "button" }, "Inert")),
    createElement("button", { type: "button", tabIndex: -1 }, "Skipped"),
  );
}

let root: Root | null = null;
afterEach(() => {
  flushSync(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function open(onClose?: () => void) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root!.render(createElement(Dialog, { onClose })));
}
const press = (key: string, shiftKey = false) => {
  const event = new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(event);
  return event;
};
const tab = (shiftKey = false) => press("Tab", shiftKey);
const named = (text: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((element) => element.textContent === text)!;

describe("modal dialog focus trap", () => {
  it("reaches transcript links and skips hidden, inert and untabbable controls", () => {
    open();

    named("Close").focus();
    expect(tab().defaultPrevented).toBe(false);
    named("Source").focus();
    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(named("Close"));
    expect(tab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(named("Source"));
    document.querySelector<HTMLElement>("[role=dialog]")!.focus();
    tab(true);
    expect(document.activeElement).toBe(named("Source"));
  });

  it("moves focus into the dialog and gives it back on close", () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    open();
    expect(document.activeElement).toBe(document.querySelector("[role=dialog]"));
    flushSync(() => root!.unmount());
    expect(document.activeElement).toBe(opener);
  });

  it("closes on Escape without letting the page see it, unless a field inside handled it", () => {
    const onClose = vi.fn<() => void>();
    const page = vi.fn();
    open(onClose);
    document.body.addEventListener("keydown", page, { once: true });
    expect(press("Escape").defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    expect(page).not.toHaveBeenCalled();
    named("Close").focus();
    named("Close").addEventListener("keydown", (event) => event.preventDefault());
    press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
