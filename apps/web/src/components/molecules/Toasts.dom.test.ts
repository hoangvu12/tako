// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { say, sayWithUndo, takeToastBack, Toasts } from "./Toasts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KIND = "note";
let root: Root;
const onGone = vi.fn();
const toast = () => document.querySelector<HTMLElement>("[data-toast]");
const region = () => document.querySelector<HTMLElement>(".tako-toasts")!;
const button = (label: string) => [...toast()!.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent === label || one.getAttribute("aria-label") === label);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(async () => {
  vi.useFakeTimers();
  onGone.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(Toasts)));
});
afterEach(async () => {
  await act(async () => { takeToastBack(KIND); });
  await wait(1_000);
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("goes after its time when nobody touches it", async () => {
  await act(async () => say("Note forgotten", { kind: KIND, ms: 8_000, onGone }));
  await wait(7_000);
  expect(onGone).not.toHaveBeenCalled();
  await wait(2_000);
  expect(onGone).toHaveBeenCalledOnce();
});

it("holds while the pointer is on it, then gives back only the time that was left", async () => {
  await act(async () => say("Note forgotten", { kind: KIND, ms: 8_000, onGone }));
  await wait(5_000);
  await act(async () => { region().dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" })); });
  await wait(60_000);
  expect(onGone).not.toHaveBeenCalled();
  await act(async () => { region().dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" })); });
  await wait(4_500);
  expect(onGone).toHaveBeenCalledOnce();
});

it("holds while keyboard focus is inside it", async () => {
  await act(async () => say("Note forgotten", { kind: KIND, ms: 8_000, onGone }));
  await act(async () => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    button("Dismiss")!.focus();
  });
  await wait(60_000);
  expect(onGone).not.toHaveBeenCalled();
});

it("shows only the newest words of one kind", async () => {
  await act(async () => { say("First", { kind: KIND }); say("Second", { kind: KIND }); });
  expect([...document.querySelectorAll("[data-toast]")].map((one) => one.textContent)).toEqual([expect.stringContaining("Second")]);
});

it("says why an Undo failed, with no second Undo", async () => {
  const undo = vi.fn(() => Promise.reject(new Error("offline")));
  await act(async () => sayWithUndo({ kind: KIND, text: "Note forgotten", failedText: "The note could not come back", undo }));
  await act(async () => button("Undo")!.click());
  expect(undo).toHaveBeenCalledOnce();
  expect(toast()!.textContent).toContain("The note could not come back");
  expect(button("Undo")).toBeUndefined();
});

it("keeps the answer that its own button wrote in its place", async () => {
  await act(async () => say("Scout is archived", { kind: KIND, action: { label: "Undo", onPress: async () => say("Scout couldn't come back", { kind: KIND, tone: "error" }) } }));
  await act(async () => button("Undo")!.click());
  await wait(1_000);
  expect(toast()!.textContent).toContain("Scout couldn't come back");
});

it("goes once its button has done its work", async () => {
  await act(async () => say("Saved", { kind: KIND, onGone, action: { label: "Open", onPress: () => {} } }));
  await act(async () => button("Open")!.click());
  await wait(1_000);
  expect(toast()).toBeNull();
  expect(onGone).toHaveBeenCalledOnce();
});

it("centres on the chat column beside an open sidebar", async () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
  const main = document.body.appendChild(document.createElement("main"));
  vi.spyOn(main, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 0, 600, 700));
  await act(async () => say("Sent", { kind: KIND }));
  expect(region().style.insetInlineStart).toBe("600px");
});
