// @vitest-environment happy-dom
import { createElement, StrictMode, useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { pressEscape } from "@/testing/window-input";
import { RichTable, TableDialog } from "./RichTable";

function Opener() {
  const [open, setOpen] = useState(false);
  return createElement("div", null,
    createElement("button", { type: "button", onClick: () => setOpen(true) }, "Preview"),
    open && createElement(TableDialog, { title: "q3-hours.csv", onClose: () => setOpen(false), children: "rows" }));
}

const preview = () => document.querySelector<HTMLElement>("[role=dialog]");
const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
describe("the preview dialog", () => {
  let host: HTMLDivElement;
  let root: Root;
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
      await act(async () => host.querySelector("button")!.click());
      await see(() => expect(preview()?.textContent).toContain("rows"));
    };
    await open();
    act(() => preview()!.querySelector<HTMLButtonElement>("button[aria-label=Close]")!.click());
    await see(() => expect(preview()).toBeNull());
    await open();
    act(() => pressEscape());
    await see(() => expect(preview()).toBeNull());
  });

  it("leaves the chat's table whole after a search and a sort in the large view", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    const senders = () => [...host.querySelectorAll("tbody tr")].map((row) => row.textContent);
    act(() => root.render(createElement(RichTable, { columns: [{ text: "Sender" }], rows: [[{ text: "Mira" }], [{ text: "Ada" }], [{ text: "Milo" }]] })));
    act(() => host.querySelector<HTMLButtonElement>("[data-table-expand]")!.click());
    await see(() => expect(preview()?.querySelector("tbody")).toBeTruthy());
    const dialog = preview()!;
    act(() => dialog.querySelector<HTMLButtonElement>('button[aria-label="Sort by Sender"]')!.click());
    const search = dialog.querySelector("input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "mi");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await see(() => expect([...dialog.querySelectorAll("tbody tr")].map((row) => row.textContent)).toEqual(["Milo", "Mira"]));
    act(() => pressEscape());
    await see(() => expect(preview()).toBeNull());
    expect(senders()).toEqual(["Mira", "Ada", "Milo"]);
  });
});
