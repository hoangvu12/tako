// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: () => {} }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: fixture.api, useStore: () => ({ state: original.initialState, dispatch: fixture.dispatch }) };
});

import { CommandPalette, openCommandPalette } from "./CommandPalette";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); });

const searchField = () => document.querySelector<HTMLInputElement>("input[aria-label]")!;
const type = (words: string) => act(async () => {
  const field = searchField();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, words);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

it("when search is unavailable, Enter in the search field tries again, as Try again does", async () => {
  fixture.api.mockRejectedValue(new Error("Server unreachable"));
  await act(async () => { root.render(createElement(CommandPalette)); });
  await act(async () => { openCommandPalette(); });
  await type("zzqx quarterly lunch");
  await wait(250);
  expect(document.body.textContent).toContain("Try again");
  const before = fixture.api.mock.calls.length;
  await act(async () => { searchField().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await wait(250);
  expect(fixture.api.mock.calls.length).toBeGreaterThan(before);
});

it("is empty from the moment it opens again, so words typed at once don't join the last ones", async () => {
  fixture.api.mockResolvedValue({ hits: [] });
  await act(async () => { root.render(createElement(CommandPalette)); });
  await act(async () => { openCommandPalette(); });
  await type("Bot settings");
  await act(async () => { searchField().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  const whenFocused: string[] = [];
  const note = (event: FocusEvent) => { whenFocused.push((event.target as HTMLInputElement).value); };
  document.addEventListener("focusin", note);
  await act(async () => { openCommandPalette(); });
  document.removeEventListener("focusin", note);
  expect(whenFocused).toEqual([""]);
});
