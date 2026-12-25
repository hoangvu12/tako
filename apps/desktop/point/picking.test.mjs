import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { createHelper } from "./helper.mjs";
import { createPicking } from "./picking.mjs";

const PROGRAM = fileURLToPath(new URL("../fixtures/point-helper.mjs", import.meta.url));
const AREA = { x: 10, y: 20, width: 300, height: 90 };
const BUTTON = { x: 120, y: 110 }, PRIVATE = { x: 220, y: 110 }, PAINTED = { x: 320, y: 110 }, CHANGING = { x: 420, y: 110 }, BROKEN = { x: 520, y: 110 }, SLOW = { x: 620, y: 110 }, SILENT = { x: 720, y: 110 }, EMPTY = { x: 20, y: 110 };
let helper, picking, missed, told, hovered;
const labels = (picks) => picks.map(({ label }) => label);
const seen = (read) => vi.waitFor(() => { const value = read(); expect(value).toBeTruthy(); return value; }, 5_000);

const pickingWith = (asked) => createPicking({
  helper: asked, readsUntil: () => new AbortController().signal, areaLabel: ({ width, height }) => `Area ${width} × ${height}`,
  onChange: () => hovered.push(picking.hover()?.label ?? picking.hover()?.found), onPick: () => told.push(picking.picks().map(({ app }) => app)), onMiss: (why) => missed.push(why),
});

beforeEach(() => {
  missed = [];
  told = [];
  hovered = [];
  helper = createHelper({ command: process.execPath, args: [PROGRAM], answerWithinMs: 1_000 });
  helper.open(["1"]);
  picking = pickingWith(helper);
});
afterEach(() => { picking.stop(); helper.closeWhenAnswered(); });

it("outlines what the pointer rests on, and hands over what was picked without the parts a bot must not get", async () => {
  picking.pointerAt(BUTTON);
  expect(await seen(() => picking.hover())).toMatchObject({ found: "thing", label: "Order", icon: "aWNvbg==" });
  picking.click(BUTTON, false);
  const { picks: handed, hasLostPicks } = await picking.handOver();
  expect(hasLostPicks).toBe(false);
  expect(handed.map(({ record }) => record)).toEqual([{
    source: "screen", app: "Edge", window: "", page: "", url: "https://example.com/menu", kind: "button", label: "Order", value: "", link: "", text: "", selection: "",
  }]);
  expect(handed[0].picture.type).toBe("image/png");
  expect(handed[0].picture.bytes.toString()).toBe("a picture");
  expect(picking.picks()).toEqual([]);
});

it("hands over what was clicked before anything was known about it", async () => {
  picking.click(BUTTON, false);
  expect(labels((await picking.handOver()).picks)).toEqual(["Order"]);
});

it("waits for a helper that takes longer to start than it may take to answer", async () => {
  helper.closeWhenAnswered();
  helper = createHelper({ command: process.execPath, args: [PROGRAM, "700"], answerWithinMs: 400 });
  picking = pickingWith(helper);
  picking.click(BUTTON, false);
  expect(labels((await picking.handOver()).picks)).toEqual(["Order"]);
});

it("adds things with the key down, takes a picked one away again, and a plain click starts over", async () => {
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(BUTTON, true);
  picking.area(AREA, true);
  expect(labels(picking.picks())).toEqual(["Order", "Area 300 × 90"]);
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(BUTTON, true);
  expect(labels(picking.picks())).toEqual(["Area 300 × 90"]);
  picking.click(BUTTON, false);
  expect(labels(picking.picks())).toEqual(["Order"]);
});

it("tells of a dragged box at once, and again when its program is known", async () => {
  picking.area(AREA, false);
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
  for (const [at, why] of [[EMPTY, "nothing"], [PAINTED, "window"], [SILENT, "failed"], [BROKEN, "failed"]]) {
    missed = [];
    picking.click(at, false);
    await seen(() => missed[0] === why);
  }
  picking.click(BUTTON, false);
  await seen(() => picking.picks().length === 1);
});

it("hands over a thing only while it is what was outlined, and says that one is missing", async () => {
  picking.pointerAt(CHANGING);
  await seen(() => picking.hover());
  picking.click(CHANGING, false);
  picking.area(AREA, true);
  const { picks, hasLostPicks } = await picking.handOver();
  expect(labels(picks)).toEqual(["Area 300 × 90"]);
  expect(hasLostPicks).toBe(true);
});

it("outlines what a picked thing turned into before it is handed over", async () => {
  picking.pointerAt(CHANGING);
  await seen(() => picking.hover());
  picking.click(CHANGING, false);
  expect(labels(picking.picks())).toEqual(["Reply"]);
  await seen(() => picking.picks()[0].label === "Delete");
  expect(labels((await picking.handOver()).picks)).toEqual(["Delete"]);
});

it("keeps the order of the clicks, whichever is known first, and a plain pick replaces all before it", async () => {
  picking.click(SLOW, false);
  picking.area(AREA, false);
  expect(labels((await picking.handOver()).picks)).toEqual(["Area 300 × 90"]);

  picking.area(AREA, false);
  picking.click(SLOW, false);
  expect(labels((await picking.handOver()).picks)).toEqual(["Slow"]);

  picking.click(SLOW, false);
  picking.area(AREA, false);
  picking.click(BUTTON, true);
  await seen(() => picking.picks().length === 2);
  expect(labels(picking.picks())).toEqual(["Area 300 × 90", "Order"]);

  picking.click(SLOW, false);
  picking.area(AREA, true);
  expect(labels(picking.picks())).toEqual(["Area 300 × 90"]);
  await seen(() => picking.picks().length === 2);
  expect(labels(picking.picks())).toEqual(["Slow", "Area 300 × 90"]);
});

it("does not bring back what a plain pick replaced when that pick is taken away", async () => {
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(SLOW, true);
  picking.click(BUTTON, false);
  picking.click(BUTTON, true);
  expect((await picking.handOver()).picks).toEqual([]);
});

const area = (width) => ({ ...AREA, width });

it("hands over the last five picks and none before them when one of the five cannot be read", async () => {
  for (const width of [1, 2, 3, 4, 5]) picking.area(area(width), true);
  picking.click(EMPTY, true);
  expect(labels(picking.picks())).toEqual(["Area 2 × 90", "Area 3 × 90", "Area 4 × 90", "Area 5 × 90"]);
  const { picks, hasLostPicks } = await picking.handOver();
  expect(labels(picks)).toEqual(["Area 2 × 90", "Area 3 × 90", "Area 4 × 90", "Area 5 × 90"]);
  expect(hasLostPicks).toBe(true);
});

it("does not bring a pushed out pick back when another one is taken away", async () => {
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  for (const width of [1, 2, 3, 4]) picking.area(area(width), true);
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(BUTTON, true);
  picking.area(area(5), true);
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.click(BUTTON, true);
  expect(labels(picking.picks())).toEqual(["Area 2 × 90", "Area 3 × 90", "Area 4 × 90", "Area 5 × 90"]);
});

it("takes away what a plain click replaces at once, also when the click picks nothing", async () => {
  picking.area(AREA, false);
  picking.click(PAINTED, false);
  expect(picking.picks()).toEqual([]);
  await seen(() => missed[0] === "window");
  expect(picking.picks()).toEqual([]);
  expect((await picking.handOver()).picks).toEqual([]);
});

it("takes a pointer that crosses other things to be over the painted window until it knows better", async () => {
  picking.pointerAt(PAINTED);
  await seen(() => picking.hover());
  picking.pointerAt(SLOW);
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover()?.label === "Order");
  expect(hovered).toEqual(["window", "Order"]);
});

it("outlines nothing after a dragged box until the pointer moves", async () => {
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
  picking.area(AREA, false);
  await seen(() => told.length === 2);
  expect(picking.hover()).toBeNull();
  picking.pointerAt(BUTTON);
  await seen(() => picking.hover());
});

it("keeps to one look at a time when it is stopped and started during a look", async () => {
  const looks = [];
  picking = pickingWith({ look: () => new Promise((resolve) => looks.push(resolve)) });
  picking.pointerAt(BUTTON);
  picking.stop();
  picking.pointerAt(PRIVATE);
  expect(looks).toHaveLength(2);
  looks[0]({ found: "nothing" });
  await new Promise((resolve) => setImmediate(resolve));
  picking.pointerAt(PAINTED);
  expect(looks).toHaveLength(2);
});
