import { expect, it } from "vite-plus/test";

import type { DesktopAnswer } from "../device-control/desktop-session.ts";
import { pointerOf } from "./bot-pointer.ts";

const said = (data: unknown): DesktopAnswer => ({ content: [{ type: "text", text: JSON.stringify({ ok: true, data }) }], isError: false });
const done = Promise.resolve(said({ action: "click" }));
const pointer = (command: string, args: Record<string, unknown>, answer = done, bounds: unknown = { value: { x: 270, y: 115, width: 160, height: 36 } }) =>
  pointerOf({ name: `desktop_${command}`, arguments: args, headed: false }, answer, async () => said(bounds));

it("shows the middle of the element a click is for, and presses there", async () => {
  expect(await pointer("click", { ref_id: "@s1:e4" })).toEqual({ x: 350, y: 133, phase: "click" });
  expect(await pointer("type", { ref_id: "@s1:e4", text: "hello" })).toEqual({ x: 350, y: 133, phase: "move" });
});

it("shows a point the bot named, and a drag where it ends", async () => {
  expect(await pointer("mouse_click", { xy: "400,300" })).toEqual({ x: 400, y: 300, phase: "click" });
  expect(await pointer("drag", { from_xy: "1,2", to_xy: "610,240" })).toEqual({ x: 610, y: 240, phase: "move" });
});

it("takes the screen's point of a click inside a window from the answer", async () => {
  expect(await pointer("mouse_click", { window_id: "w1", window_xy: "5,5" }, Promise.resolve(said({ x: 85, y: 65 })))).toEqual({ x: 85, y: 65, phase: "click" });
});

it("shows nothing for a key, a read, or an element that is gone", async () => {
  expect(await pointer("press", { combo: "enter" })).toBeNull();
  expect(await pointer("get", { ref_id: "@s1:e4", property: "value" })).toBeNull();
  expect(await pointer("click", { ref_id: "@s1:e9" }, done, {})).toBeNull();
});
