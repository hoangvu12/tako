import { expect, it } from "vite-plus/test";

import type { BotSpot } from "./computer-app.ts";
import { spotsOf } from "./bot-spot.ts";

const said = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify({ ok: true, data }) }], isError: false });
const kept: Record<string, { pid: number; source_window_id: string; bounds?: { x: number; y: number; width: number; height: number } }> = {
  "@s1:e1": { pid: 1, source_window_id: "w-66" },
  "@s1:e2": { pid: 1, source_window_id: "w-77" },
  "@s1:seen": { pid: 1, source_window_id: "w-66", bounds: { x: 200, y: 100, width: 160, height: 36 } },
};
const failed = { content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error: { message: "gone" } }) }], isError: true };
async function spots(command: string, args: Record<string, unknown>, { answer = said({}), bounds = said({ value: { x: 270, y: 115, width: 160, height: 36 } }) } = {}) {
  const all: BotSpot[] = [];
  for await (const spot of spotsOf({ name: `desktop_${command}`, arguments: args, headed: false }, Promise.resolve(answer), {
    boundsOf: async () => bounds,
    keptOf: async (ref) => kept[ref] ?? null,
  })) all.push(spot);
  return all;
}

it("says which window an element stands in", async () => {
  expect(await spots("click", { ref_id: "@s1:e1" })).toEqual([{ x: 350, y: 133, phase: "click", window: "w-66" }]);
});

it("sets off to where the bot last saw the element, and presses where it stands now", async () => {
  expect(await spots("click", { ref_id: "@s1:seen" })).toEqual([
    { x: 280, y: 118, phase: "move", window: "w-66" }, { x: 350, y: 133, phase: "click", window: "w-66" },
  ]);
});

it("shows a press where the bot last saw the element when its place can't be read any more, and none that failed", async () => {
  const setsOff = { x: 280, y: 118, phase: "move", window: "w-66" };
  expect(await spots("click", { ref_id: "@s1:seen" }, { bounds: failed })).toEqual([setsOff, { ...setsOff, phase: "click" }]);
  expect(await spots("click", { ref_id: "@s1:seen" }, { bounds: failed, answer: failed })).toEqual([setsOff]);
});

it("drags from the window it starts in to the one it ends in", async () => {
  expect(await spots("drag", { from: "@s1:e1", to: "@s1:e2" })).toEqual([
    { x: 350, y: 133, phase: "move", window: "w-66" }, { x: 350, y: 133, phase: "drag", window: "w-77" },
  ]);
});

it("counts a place in a window from that window's corner, and a place on the screen from the screen's", async () => {
  expect(await spots("mouse_click", { window_id: "w-66", window_xy: "40,12.4", count: 2 })).toEqual([
    { x: 40, y: 12, phase: "click", fromCornerOf: "w-66" }, { x: 40, y: 12, phase: "click", fromCornerOf: "w-66" },
  ]);
  expect(await spots("mouse_click", { xy: "400,300" })).toEqual([{ x: 400, y: 300, phase: "click" }]);
  expect(await spots("mouse_wheel", { x: 20, y: 30, dy: -3 })).toEqual([{ x: 20, y: 30, phase: "move" }]);
});

it("is nowhere for a key, a read or a place that is no place", async () => {
  expect(await spots("press", { combo: "tab", window_id: "w-66" })).toEqual([]);
  expect(await spots("get", { ref_id: "@s1:e1", property: "value" })).toEqual([]);
  expect(await spots("mouse_click", { window_id: "w-66", window_xy: "left,top" })).toEqual([]);
});
