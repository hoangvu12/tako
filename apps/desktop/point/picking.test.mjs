import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { createHelper } from "./helper.mjs";
import { createPicking } from "./picking.mjs";

const PROGRAM = fileURLToPath(new URL("../fixtures/point-helper.mjs", import.meta.url));
const BUTTON = { x: 120, y: 110 }, PRIVATE = { x: 220, y: 110 }, PAINTED = { x: 320, y: 110 }, SILENT = { x: 420, y: 110 }, EMPTY = { x: 20, y: 110 };
let helper, picking, missed, handed, told;
const seen = (read) => vi.waitFor(() => { const value = read(); expect(value).toBeTruthy(); return value; }, 5_000);

const pickingWith = (asked) => createPicking({
  helper: asked, areaLabel: ({ width, height }) => `Area ${width} × ${height}`,
  onChange() {}, onPick: () => told.push(picking.picks().map(({ app }) => app)), onMiss: (why) => missed.push(why),
});

beforeEach(() => {
  missed = [];
  told = [];
  handed = null;
  helper = createHelper({ command: process.execPath, args: [PROGRAM], answerWithinMs: 1_000 });
  helper.open(["1"]);
  picking = pickingWith(helper);
});
afterEach(() => { picking.stop(); helper.closeWhenAnswered(); });

it("outlines what the pointer rests on, and hands over what was picked without the parts a bot must not get", async () => {
  picking.pointerAt(BUTTON);
  expect(await seen(() => picking.hover())).toMatchObject({ found: "thing", label: "Order", icon: "aWNvbg==" });
  picking.click(BUTTON, false);
  handed = await picking.takeAllRead();
  expect(handed.map(({ record }) => record)).toEqual([{
    source: "screen", app: "Edge", window: "", page: "", url: "https://example.com/menu", kind: "button", label: "Order", value: "", link: "", text: "", selection: "",
  }]);
  expect(handed[0].picture.type).toBe("image/png");
  expect(handed[0].picture.bytes.toString()).toBe("a picture");
  expect(picking.picks()).toEqual([]);
});

it("hands over what was clicked before anything was known about it", async () => {
  picking.click(BUTTON, false);
  expect((await picking.takeAllRead()).map(({ record }) => record.label)).toEqual(["Order"]);
});

it("waits for a helper that takes longer to start than it may take to answer", async () => {
  helper.closeWhenAnswered();
  helper = createHelper({ command: process.execPath, args: [PROGRAM, "700"], answerWithinMs: 400 });
  picking = pickingWith(helper);
  picking.click(BUTTON, false);
  expect((await picking.takeAllRead()).map(({ record }) => record.label)).toEqual(["Order"]);
});

it("adds things with the key down, takes a picked one away again, and a plain click starts over", async () => {
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(BUTTON, true);
  picking.area({ x: 10, y: 20, width: 300, height: 90 }, true);
  expect(picking.picks().map(({ label }) => label)).toEqual(["Order", "Area 300 × 90"]);
  picking.click(BUTTON, true);
  expect(picking.picks().map(({ label }) => label)).toEqual(["Area 300 × 90"]);
  picking.click(BUTTON, false);
  expect(picking.picks().map(({ label }) => label)).toEqual(["Order"]);
});

it("tells of a dragged box at once, and again when its program is known", async () => {
  picking.area({ x: 10, y: 20, width: 300, height: 90 }, false);
  expect(told).toEqual([[""]]);
  await seen(() => told.length === 2);
  expect(told[1]).toEqual(["Edge"]);
});

it("takes back a pick that turns out to be private, and says why a click picked nothing", async () => {
  picking.pointerAt(PRIVATE);
  await seen(() => picking.hover());
  picking.click(PRIVATE, false);
  expect(picking.picks()).toHaveLength(1);
  await seen(() => missed.length === 1);
  expect(picking.picks()).toEqual([]);
  for (const [at, why] of [[EMPTY, "nothing"], [PAINTED, "window"], [SILENT, "failed"]]) {
    picking.click(at, false);
    await seen(() => missed.at(-1) === why);
  }
  picking.click(BUTTON, false);
  await seen(() => picking.picks().length === 1);
});
