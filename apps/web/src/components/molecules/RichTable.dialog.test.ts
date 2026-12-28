// @vitest-environment happy-dom
import { createElement, StrictMode, useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { RichTable, TableDialog } from "./RichTable";

function Opener() {
  const [open, setOpen] = useState(false);
  return createElement("div", null,
    createElement("button", { type: "button", onClick: () => setOpen(true) }, "Preview"),
    open && createElement(TableDialog, { title: "q3-hours.csv", returnFocus: null, onClose: () => setOpen(false), children: "rows" }));
}

const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
const closeEvents: Promise<void>[] = [];
const closeEventsArrive = () => act(async () => { await Promise.all(closeEvents.splice(0)); });

// happy-dom fires a dialog's close event inside close(); browsers queue it as a task (HTML "close the dialog"), so it
// arrives after StrictMode has mounted the dialog again.
const nativeClose = HTMLDialogElement.prototype.close;
function closeWithBrowserTiming(this: HTMLDialogElement, value?: string) {
  if (!this.open) return;
  const dispatch = this.dispatchEvent;
  this.dispatchEvent = () => true;
  try {
    nativeClose.call(this, value);
  } finally {
    this.dispatchEvent = dispatch;
  }
  closeEvents.push(new Promise((arrived) => setTimeout(() => { this.dispatchEvent(new Event("close")); arrived(); })));
}

describe("the preview dialog", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeAll(() => { HTMLDialogElement.prototype.close = closeWithBrowserTiming; });
  afterAll(() => { HTMLDialogElement.prototype.close = nativeClose; });
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it("stays open under StrictMode's mount, unmount and mount, and still closes on its X and on Escape", async () => {
    act(() => root.render(createElement(StrictMode, null, createElement(Opener))));
    const open = async () => {
      act(() => host.querySelector("button")!.click());
      expect(closeEvents).toHaveLength(1);
      await closeEventsArrive();
      return document.querySelector("dialog");
    };

    const dialog = await open();
    expect(dialog?.open).toBe(true);

    act(() => dialog!.querySelector<HTMLButtonElement>("button[aria-label]")!.click());
    await see(() => expect(document.querySelector("dialog")).toBeNull());
    await closeEventsArrive();

    const again = await open();
    expect(again?.open).toBe(true);
    act(() => { again!.dispatchEvent(new Event("cancel")); });
    await see(() => expect(document.querySelector("dialog")).toBeNull());
  });

  it("leaves the chat's table whole after a search and a sort in the large view", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const senders = () => [...host.querySelectorAll("tbody tr")].map((row) => row.textContent);
    act(() => root.render(createElement(RichTable, { columns: [{ text: "Sender" }], rows: [[{ text: "Mira" }], [{ text: "Ada" }], [{ text: "Milo" }]] })));
    act(() => host.querySelector<HTMLButtonElement>("[data-table-expand]")!.click());
    await see(() => expect(document.querySelector("dialog tbody")).not.toBeNull());
    const dialog = document.querySelector("dialog")!;
    act(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="Sort by Sender"]')!.click());
    const search = dialog.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "mi");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await see(() => expect([...dialog.querySelectorAll("tbody tr")].map((row) => row.textContent)).toEqual(["Milo", "Mira"]));
    act(() => { dialog.dispatchEvent(new Event("cancel")); });
    await see(() => expect(document.querySelector("dialog")).toBeNull());
    expect(senders()).toEqual(["Mira", "Ada", "Milo"]);
  });
});
