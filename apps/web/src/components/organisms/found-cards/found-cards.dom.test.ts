// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import "@/testing/clear-exit-ghosts";
import { MapPin } from "@/icons";
import { setLocale } from "@/lib/i18n";
import { Strip } from "./frame/Strip";
import { CardMap } from "./map/CardMap";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  setLocale("en");
  for (const name of ["IntersectionObserver", "ResizeObserver"]) vi.stubGlobal(name, class { observe() {} unobserve() {} disconnect() {} });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("opens a found thing from the keyboard after the row was dragged, while the drag itself opens none", () => {
  const opened = vi.fn();
  act(() => root.render(createElement(Strip, { label: "Found", scrollStep: 100, arrowCentreY: 20, children: createElement("li", null, createElement("button", { onClick: opened }, "Lamp")) })));
  const row = host.querySelector("ul")!, lamp = row.querySelector("button")!;
  row.setPointerCapture = () => {};
  const pointer = (type: string, clientX: number) => act(() => void lamp.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse", button: 0, clientX })));
  pointer("pointerdown", 100);
  pointer("pointermove", 40);
  pointer("pointerup", 40);
  const click = (detail: number) => act(() => void lamp.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })));
  click(1);
  expect(opened).not.toHaveBeenCalled();
  click(0);
  expect(opened).toHaveBeenCalledTimes(1);
});

it.each([["its button", "button"], ["Escape", "key"]])("puts a map moved in full screen back when it is left with %s", async (_way, way) => {
  const pins = [{ id: "a", position: { lat: 38.71, lon: -9.13 }, name: "Quay", icon: MapPin }, { id: "b", position: { lat: 38.72, lon: -9.15 }, name: "Lantern", icon: MapPin }];
  await act(async () => root.render(createElement(CardMap, { inChatSize: { width: 400, height: 300 }, pins, countLabel: "2 places", tint: "#f00", clear: { top: 60, right: 60, bottom: 60, left: 60 }, onPick() {} })));
  const press = (label: string) => act(async () => [...document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`)].at(-1)!.click());
  const movedBack = () => [...document.querySelectorAll("button")].every((button) => button.textContent !== "2 places");
  await press("Full screen");
  await press("Zoom in");
  expect(movedBack()).toBe(false);
  if (way === "button") await press("Leave full screen");
  else await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await vi.waitFor(() => expect(document.querySelector("[role=dialog]:not([data-exit-ghost] *)")).toBeNull());
  expect(movedBack()).toBe(true);
});
