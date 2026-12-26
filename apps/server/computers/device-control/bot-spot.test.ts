import { expect, it } from "vite-plus/test";

import { spotOf } from "./bot-spot.ts";

const said = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify({ ok: true, data }) }], isError: false });
const spot = (command: string, args: Record<string, unknown>) => spotOf({ name: `desktop_${command}`, arguments: args, headed: false }, Promise.resolve(said({})), {
  boundsOf: async () => said({ value: { x: 270, y: 115, width: 160, height: 36 } }),
  windowOf: async (ref) => ({ "@s1:e1": "w-66", "@s1:e2": "w-77" })[ref],
});

it("says which window an element stands in, for a drag the one it ends in", async () => {
  expect(await spot("click", { ref_id: "@s1:e1" })).toEqual({ x: 350, y: 133, phase: "click", window: "w-66" });
  expect(await spot("drag", { from: "@s1:e1", to: "@s1:e2" })).toEqual({ x: 350, y: 133, phase: "move", window: "w-77" });
});

it("counts a place in a window from that window's corner, and a place on the screen from the screen's", async () => {
  expect(await spot("mouse_click", { window_id: "w-66", window_xy: "40,12.4" })).toEqual({ x: 40, y: 12, phase: "click", fromCornerOf: "w-66" });
  expect(await spot("mouse_click", { xy: "400,300" })).toEqual({ x: 400, y: 300, phase: "click" });
  expect(await spot("mouse_wheel", { x: 20, y: 30, dy: -3 })).toEqual({ x: 20, y: 30, phase: "move" });
});

it("is nowhere for a key, a read or a place that is no place", async () => {
  expect(await spot("press", { combo: "tab", window_id: "w-66" })).toBeNull();
  expect(await spot("get", { ref_id: "@s1:e1", property: "value" })).toBeNull();
  expect(await spot("mouse_click", { window_id: "w-66", window_xy: "left,top" })).toBeNull();
});
