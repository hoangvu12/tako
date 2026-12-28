// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { pickFromList } from "@/testing/pick-from-list";
import { DateField } from "./DateField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const picked = vi.fn();
let root: Root;
const press = (element: Element) => act(async () => { (element as HTMLElement).click(); });
const field = () => document.querySelector('button[aria-label^="Starts"]')!;
const days = () => [...document.querySelectorAll<HTMLElement>("[role=dialog] [data-value]")];
const day = (date: string) => days().find((one) => one.dataset.value === date)!;
const listNamed = (name: string) => document.querySelector<HTMLElement>(`[role=combobox][aria-label="${name}"]`)!;

beforeEach(async () => {
  picked.mockClear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(DateField, { label: "Starts", value: "2026-10-14", min: "2026-10-13", onValueChange: picked })));
  await press(field());
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("opens on the month of its date and offers no day before the first one allowed", async () => {
  expect(day("2026-10-14").getAttribute("aria-selected")).toBe("true");
  expect(day("2026-10-12").getAttribute("aria-disabled")).toBe("true");
  await press(day("2026-10-12"));
  expect(picked).not.toHaveBeenCalled();
});

it("jumps by year and by month, shows six weeks in each, and closes on the day pressed", async () => {
  expect(days()).toHaveLength(42);
  await pickFromList(listNamed("Year"), "2027");
  await pickFromList(listNamed("Month"), "February");
  expect(days()).toHaveLength(42);
  await press(day("2027-02-03"));
  expect(picked.mock.calls).toEqual([["2027-02-03"]]);
  await vi.waitFor(() => expect(document.querySelector("[role=dialog]:not([data-ending-style])")).toBeNull());
});

it("closes on a press on the day it already has, and keeps that day", async () => {
  await press(day("2026-10-14"));
  expect(picked.mock.calls).toEqual([["2026-10-14"]]);
});
