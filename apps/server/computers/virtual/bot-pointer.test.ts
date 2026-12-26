import { expect, it } from "vite-plus/test";

import type { DesktopAnswer } from "../device-control/desktop-session.ts";
import { pointedSteps, pointerOf } from "./bot-pointer.ts";

const said = (data: unknown): DesktopAnswer => ({ content: [{ type: "text", text: JSON.stringify({ ok: true, data }) }], isError: false });
const done = Promise.resolve(said({ action: "click" }));
const stepsOf = (command: string, args: Record<string, unknown>) => pointedSteps({ name: `desktop_${command}`, arguments: args, headed: false });
const pointers = (command: string, args: Record<string, unknown>, answer = done, bounds: unknown = { value: { x: 270, y: 115, width: 160, height: 36 } }) =>
  Promise.all(stepsOf(command, args).map((step) => pointerOf(step, answer, async () => said(bounds))));

it("shows the middle of the element a click is for, and presses there", async () => {
  expect(await pointers("click", { ref_id: "@s1:e4" })).toEqual([{ x: 350, y: 133, phase: "click" }]);
  expect(await pointers("type", { ref_id: "@s1:e4", text: "hello" })).toEqual([{ x: 350, y: 133, phase: "move" }]);
});

it("shows a point the bot named, and a drag from its start to its end", async () => {
  expect(await pointers("mouse_click", { xy: "400,300" })).toEqual([{ x: 400, y: 300, phase: "click" }]);
  expect(await pointers("drag", { from_xy: "1,2", to_xy: "610,240" })).toEqual([{ x: 1, y: 2, phase: "move" }, { x: 610, y: 240, phase: "drag" }]);
});

it("presses as often as the call does, three times at most", () => {
  const times = (command: string, args: Record<string, unknown> = {}) => stepsOf(command, { ref_id: "@s1:e4", ...args }).map((step) => step.times);
  expect([times("click"), times("double_click"), times("triple_click"), times("mouse_click", { count: 2 }), times("mouse_click", { count: 9 })]).toEqual([[1], [2], [3], [2], [3]]);
});

it("takes the screen's point of a click inside a window from the answer", async () => {
  expect(await pointers("mouse_click", { window_id: "w1", window_xy: "5,5" }, Promise.resolve(said({ x: 85, y: 65 })))).toEqual([{ x: 85, y: 65, phase: "click" }]);
});

it("shows nothing for a key, a read, or an element that is gone", async () => {
  expect(await pointers("press", { combo: "enter" })).toEqual([]);
  expect(await pointers("get", { ref_id: "@s1:e4", property: "value" })).toEqual([]);
  expect(await pointers("click", { ref_id: "@s1:e9" }, done, {})).toEqual([null]);
});
