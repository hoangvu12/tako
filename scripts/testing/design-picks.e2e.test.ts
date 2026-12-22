import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import type { DesignNode } from "../../packages/shared/design/design.ts";
import { CANVAS, CARD, COMPOSER, openDesignsApp, SURFACE, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.DUSK_UI_E2E === "1";
if (!enabled) console.log("skipping picks on the Canvas: set DUSK_UI_E2E=1 to run them in an isolated browser");

const [TODAY_TO_TRIP, SCREEN_W, SCREEN_H] = [470, 390, 844];
const SCREEN_LEFT = { today: 0, trip: TODAY_TO_TRIP, packing: 2 * TODAY_TO_TRIP };
const FRIDAY = { x: 125, y: 440 }, SATURDAY = { x: 130, y: 506 };
const MARK_WITHIN = 5;
const NEAR_THE_BOTTOM = { x: 195, y: 800 };

describe.skipIf(!enabled)("picking on the Canvas", () => {
  let app: DesignsApp;
  let designs: string;
  beforeAll(async () => {
    app = await openDesignsApp();
    designs = join(app.dataDir, "designs", app.botId);
  }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);
  afterEach(() => { expect(app.errors.splice(0)).toEqual([]); });

  const open = async () => {
    await app.load();
    mkdirSync(designs, { recursive: true });
    writeFileSync(join(designs, `${app.design!.id}.json`), JSON.stringify(app.design));
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
  };
  const view = async () => {
    const today = await app.box("[data-canvas-screen=today]"), trip = await app.box("[data-canvas-screen=trip]");
    return { x: today.x, y: today.y + today.height, zoom: (trip.x - today.x) / TODAY_TO_TRIP };
  };
  const on = async (screen: keyof typeof SCREEN_LEFT, at: { x: number; y: number }) => {
    const { x, y, zoom } = await view();
    return { x: x + (SCREEN_LEFT[screen] + at.x) * zoom, y: y + at.y * zoom };
  };
  const pick = async (screen: keyof typeof SCREEN_LEFT, at: { x: number; y: number }, shift = false) => { await app.clickAt(await on(screen, at), shift); };
  const chips = (): Promise<string[]> => app.evaluate(`[...document.querySelectorAll("[data-pointed-chip]")].map((chip) => chip.innerText.replace(/\\s+/g, " ").trim())`);
  const marks = (kind = "picked"): Promise<string[]> => app.evaluate(`[...document.querySelectorAll("[data-${kind}]")].map((mark) => mark.getAttribute("data-${kind}"))`);
  const marksBox = async (node: string, screen: keyof typeof SCREEN_LEFT, box: { x: number; y: number; width: number; height: number }) => {
    const mark = await app.box(`[data-picked=${node}]`), from = await on(screen, box), to = await on(screen, { x: box.x + box.width, y: box.y + box.height });
    for (const gap of [from.x - mark.x, from.y - mark.y, mark.x + mark.width - to.x, mark.y + mark.height - to.y]) {
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(MARK_WITHIN);
    }
  };
  const isOpen = () => app.evaluate(`Boolean(document.querySelector('${CANVAS}'))`);

  it("picks a Screen, then a part of it, lets go of a chip, and shows with the sent message what was picked", async () => {
    await open();
    await pick("trip", FRIDAY);
    expect(await chips()).toEqual(["Trip"]);
    await marksBox("trip", "trip", { x: 0, y: 0, width: SCREEN_W, height: SCREEN_H });

    await pick("trip", FRIDAY);
    expect(await chips()).toEqual(["“Friday” Trip"]);
    await pick("trip", SATURDAY, true);
    await pick("packing", FRIDAY, true);
    expect(await chips()).toEqual(["“Friday” Trip", "“Saturday” Trip", "Packing list"]);
    expect(await marks()).toHaveLength(3);

    await app.click("[data-pointed-chip=packing] button");
    expect(await chips()).toEqual(["“Friday” Trip", "“Saturday” Trip"]);
    expect(await marks()).toHaveLength(2);

    await app.type("Bigger, please");
    await app.press("Enter");
    await app.until(`document.querySelector("[data-pointed-note]")`, "the note under the sent message");
    expect(await app.evaluate(`document.querySelector("[data-pointed-note]").textContent`)).toBe("Pointed at “Friday” in Trip, “Saturday” in Trip");
    expect(await chips()).toEqual([]);
    expect(await marks()).toEqual([]);
  }, 120_000);

  it("brings the chips and the words back when the send fails", async () => {
    await open();
    await pick("trip", FRIDAY);
    const bot = app.design!.botId;
    await app.evaluate(`fetch("/api/bots/${bot}/designs/${app.design!.id}", { method: "DELETE" }).then((answer) => answer.text())`);
    await app.click(COMPOSER);
    await app.type("Bigger, please");
    await app.press("Enter");
    await app.until(`document.body.innerText.includes("This bot has no such Design")`, "word of the failed send");
    expect(await chips()).toEqual(["Trip"]);
    expect(await marks()).toEqual(["trip"]);
    expect(await app.evaluate(`document.querySelector('${COMPOSER}').value`)).toBe("Bigger, please");
  }, 120_000);

  it("goes back one step with each Escape: the part, its Screen, the Canvas", async () => {
    await open();
    await pick("trip", FRIDAY);
    await pick("trip", FRIDAY);
    await app.press("Escape");
    expect(await chips()).toEqual(["Trip"]);
    await app.press("Escape");
    expect(await chips()).toEqual([]);
    expect(await isOpen()).toBe(true);
    await app.press("Escape");
    await app.until(`!document.querySelector("[data-canvas-column]")`, "the closed Canvas");
  }, 120_000);

  it("picks nothing with a drag, moves with the drawing, and lets go on the empty Canvas", async () => {
    await open();
    const from = await on("today", FRIDAY);
    await app.drag(from, { x: from.x + 90, y: from.y + 40 });
    expect(await chips()).toEqual([]);

    await app.doubleClick(await on("trip", FRIDAY));
    expect(await chips()).toEqual(["Trip"]);
    const apart: number[] = await app.evaluate(`new Promise((done) => {
      const gaps = [], left = (selector) => document.querySelector(selector).getBoundingClientRect().left;
      const look = () => { gaps.push(Math.abs(left("[data-picked=trip]") - left("[data-canvas-screen=trip]"))); if (gaps.length < 30) requestAnimationFrame(look); else done(gaps); };
      document.querySelector("[data-canvas-fit]").click();
      requestAnimationFrame(look);
    })`);
    expect(Math.max(...apart)).toBeLessThan(MARK_WITHIN);

    const surface = await app.box(SURFACE);
    await app.clickAt({ x: surface.x + surface.width / 2, y: surface.y + surface.height - 6 });
    expect(await chips()).toEqual([]);
  }, 120_000);

  it("shows and picks a turned part where it is seen, and nothing where it isn't", async () => {
    await open();
    const design = app.design!;
    const added: DesignNode[] = [
      { id: "tilt", type: "frame", name: "Tilted", position: "absolute", left: 95, top: 700, width: 200, height: 20, transform: "rotate(90deg)", background: "#ff0000", children: [] },
      { id: "ghost", type: "frame", name: "Ghost", position: "absolute", left: 0, top: 560, width: 390, height: 284, opacity: 0, background: "#00ff00", children: [] },
    ];
    const today = design.nodes.today!;
    app.design = { ...design, revision: 4, nodes: { ...design.nodes, today: { ...today, children: [...today.children!, ...added.map(({ id }) => id)] }, ...Object.fromEntries(added.map((node) => [node.id, node])) } };
    await app.change({ revision: 4 });
    await pick("today", NEAR_THE_BOTTOM);
    await app.until(`document.querySelector("[data-picked=today]")`, "the picked Screen");
    await expect.poll(async () => { await pick("today", NEAR_THE_BOTTOM); return chips(); }).toEqual(["Tilted Today"]);
    await marksBox("tilt", "today", { x: 185, y: 610, width: 20, height: 200 });
    await pick("today", { x: 110, y: 710 });
    expect(await chips()).toEqual(["Today"]);
  }, 120_000);
});
