// @vitest-environment happy-dom
import { act, createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";
import { ScreenTrackpad, type RemoteInput } from "./ScreenTrackpad";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

it("lets go of a dragged thing where the finger is when the screen closes, not at the trackpad's old cursor", () => {
  const sent: Array<[number, number, number]> = [];
  const input: RemoteInput = { size: () => ({ width: 1280, height: 800 }), pointer: (x, y, mask) => sent.push([x, y, mask]), key() {}, text() {} };
  const screen = createRef<HTMLDivElement>();
  const keyboard = createRef<HTMLInputElement>();
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const show = (mode: "trackpad" | "direct") => act(() => root.render(createElement("div", { "data-computer-fullscreen": "" },
    createElement("div", { ref: screen }, createElement("canvas")),
    createElement(ScreenTrackpad, { screen, input, keyboard, label: "screen", mode }))));
  const touch = (type: string, x: number, y: number) => act(() => {
    document.querySelector("canvas")!.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: "touch", clientX: x, clientY: y }));
  });
  show("trackpad");
  const whole = { left: 0, top: 0, right: 1280, bottom: 800, width: 1280, height: 800, x: 0, y: 0, toJSON() {} };
  for (const element of document.querySelectorAll<HTMLElement>("div, canvas")) element.getBoundingClientRect = () => whole;
  touch("pointerdown", 200, 200);
  touch("pointerup", 200, 200);

  show("direct");
  touch("pointerdown", 100, 100);
  touch("pointermove", 300, 250);
  expect(sent.at(-1)).toEqual([300, 250, 1]);
  act(() => root.unmount());
  expect(sent.at(-1)).toEqual([300, 250, 0]);
});
