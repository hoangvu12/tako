import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import type { DesignNode } from "../../packages/shared/design/design.ts";
import { CANVAS, CARD, CLOSE, COMPOSER, openDesignsApp, SURFACE, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping picks on the Canvas: set TAKO_UI_E2E=1 to run them in an isolated browser");

const [TODAY_TO_TRIP, SCREEN_W, SCREEN_H] = [470, 390, 844];
const SCREEN_LEFT = { today: 0, trip: TODAY_TO_TRIP, packing: 2 * TODAY_TO_TRIP };
const FRIDAY = { x: 125, y: 440 }, SATURDAY = { x: 130, y: 506 };
const PHOTO = { x: 195, y: 250 }, TILE = { x: 60, y: 440 };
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
  const numbers = (): Promise<Record<string, string>> => app.evaluate(`Object.fromEntries([...document.querySelectorAll("[data-pick-number]")]
    .filter((mark) => mark.checkVisibility({ visibilityProperty: true })).map((mark) => [mark.dataset.pickNumber, mark.textContent]))`);
  const chipBoxes = (): Promise<Array<{ left: number; width: number }>> => app.evaluate(`[...document.querySelectorAll("[data-pointed-chip]")].map((chip) => { const { left, width } = chip.getBoundingClientRect(); return { left, width }; })`);
  const watchSends = () => app.evaluate(`{ const send = window.fetch; window.__sends = []; window.fetch = (...args) => { if (/\\/messages$/.test(String(args[0]?.url ?? args[0])) && args[1]?.method === "POST") window.__sends.push(JSON.parse(args[1].body)); return send(...args); }; undefined; }`);
  const send = async (text: string) => {
    await app.click(COMPOSER);
    await app.type(text);
    await app.press("Enter");
    await app.until(`window.__sends.some((sent) => sent.text === ${JSON.stringify(text)})`, "the sent message");
    return app.evaluate(`window.__sends.findLast((sent) => sent.text === ${JSON.stringify(text)})`);
  };
  const lastNote = (): Promise<string | undefined> => app.evaluate(`[...document.querySelectorAll("[data-pointed-note]")].at(-1)?.innerText.replace(/\\s+/g, " ")`);
  const readByTheBot = (): string => JSON.stringify(JSON.parse(readFileSync(join(app.dataDir, "fake-claude-dump.json"), "utf8")).prompt).replaceAll('\\"', '"').replaceAll("\\n", "\n");
  const isOpen = () => app.evaluate(`Boolean(document.querySelector('${CANVAS}'))`);

  it("picks a Screen, then a part of it, lets go of a chip, and shows with the sent message what was picked", async () => {
    await open();
    await pick("trip", FRIDAY);
    expect(await chips()).toEqual(["Trip"]);
    await marksBox("trip", "trip", { x: 0, y: 0, width: SCREEN_W, height: SCREEN_H });

    await pick("trip", FRIDAY);
    expect(await chips()).toEqual(["“Friday” Trip"]);
    expect(await numbers()).toEqual({});
    const [alone] = await chipBoxes();
    await pick("trip", SATURDAY, true);
    await expect.poll(chips).toEqual(["1 “Friday” Trip", "2 “Saturday” Trip"]);
    expect((await chipBoxes())[0]).toEqual(alone);
    await pick("today", PHOTO, true);
    await pick("today", PHOTO, true);
    await pick("packing", FRIDAY, true);
    await pick("today", TILE, true);
    expect(await chips()).toEqual(["1 “Friday” Trip", "2 “Saturday” Trip", "3 A part of the design Today", "4 Packing list", "5 A part of the design Today"]);
    const [friday, saturday, photo, packing, tile] = await marks() as [string, string, string, string, string];
    expect(await numbers()).toEqual({ [friday]: "1", [saturday]: "2", [photo]: "3", [packing]: "4", [tile]: "5" });

    const widths = (await chipBoxes()).map(({ width }) => width);
    await app.click(`[data-pointed-chip=${photo}] button`);
    expect(await chips()).toEqual(["1 “Friday” Trip", "2 “Saturday” Trip", "4 Packing list", "5 A part of the design Today"]);
    expect(await numbers()).toEqual({ [friday]: "1", [saturday]: "2", [packing]: "4", [tile]: "5" });
    expect((await chipBoxes()).map(({ width }) => width)).toEqual(widths.toSpliced(2, 1));

    await app.type("1 bigger, 2 in the blue of 4");
    await app.press("Enter");
    await expect.poll(lastNote).toBe("1 “Friday” in Trip 2 “Saturday” in Trip 4 Packing list 5 A part of the design in Today");
    await expect.poll(readByTheBot).toContain("1 bigger, 2 in the blue of 4");
    expect(readByTheBot().split("\n").flatMap((line) => /^\d\. [^;]*/.exec(line)?.[0] ?? [])).toEqual([
      `1. text ${friday} in the Screen "Trip" (trip)`, `2. text ${saturday} in the Screen "Trip" (trip)`, '4. Screen "Packing list" (packing)', `5. frame ${tile} in the Screen "Today" (today)`,
    ]);
    expect(await chips()).toEqual([]);
    expect(await marks()).toEqual([]);
  }, 120_000);

  it("shows no number for one pick, in the composer, on the Canvas or with the sent message, unless it kept a higher one", async () => {
    await open();
    await pick("trip", FRIDAY);
    await pick("packing", FRIDAY, true);
    await app.click("[data-pointed-chip=packing] button");
    await expect.poll(chips).toEqual(["Trip"]);
    await expect.poll(numbers).toEqual({});
    await app.type("Bigger, please");
    await app.press("Enter");
    await expect.poll(lastNote).toBe("Pointed at Trip");

    await pick("trip", FRIDAY);
    await pick("packing", FRIDAY, true);
    await app.click("[data-pointed-chip=trip] button");
    await expect.poll(chips).toEqual(["2 Packing list"]);
    expect(await numbers()).toEqual({ packing: "2" });
    await app.type("Smaller, please");
    await app.press("Enter");
    await expect.poll(lastNote).toBe("2 Packing list");
  }, 120_000);

  it("keeps the numbers of picks at one corner apart", async () => {
    await open();
    app.design = { ...app.design!, revision: 4, nodes: { ...app.design!.nodes, cover: { id: "cover", type: "frame", name: "Cover", left: 940, top: 900, width: 390, height: 300, children: ["photo"] }, photo: { id: "photo", type: "frame", name: "Photo", width: 390, height: 200, background: "#ff0000", children: [] } }, screens: [...app.design!.screens, "cover"] };
    await app.change({ revision: 4 });
    await app.until(`document.querySelector("[data-canvas-screen=cover]")`, "the new Screen");
    await app.click("[data-canvas-fit]");
    await app.settled();
    await pick("packing", { x: 195, y: 1000 });
    await pick("packing", { x: 195, y: 1000 }, true);
    await pick("packing", { x: 195, y: 1150 }, true);
    expect((await marks()).toSorted()).toEqual(["cover", "photo"]);
    const [photo, cover] = [await app.box("[data-pick-number=photo] circle"), await app.box("[data-pick-number=cover] circle")];
    expect(Math.abs(photo.x - cover.x)).toBeGreaterThanOrEqual(photo.width);
  }, 120_000);

  it("sends what the open Canvas shows with a message that points at nothing", async () => {
    await open();
    await watchSends();
    const seen = { designId: app.design!.id, revision: app.design!.revision };
    const notes = () => app.evaluate(`document.querySelectorAll("[data-pointed-note]").length`), notesBefore = await notes();
    const whole = await send("Which one is best?");
    expect(whole.inView).toEqual({ ...seen, screens: ["today", "trip", "packing"] });
    expect(whole).not.toHaveProperty("pointed");
    await app.until(`[...document.querySelectorAll("[data-message-row]")].some((row) => row.innerText.includes("Which one is best?"))`, "the sent message in the chat");
    expect(await notes()).toBe(notesBefore);

    const friday = await on("trip", FRIDAY);
    for (let step = 0; step < 3; step++) await app.wheel(friday, { y: -300 }, true);
    await expect.poll(async () => (await view()).zoom).toBeGreaterThan(2);
    expect((await send("And this one?")).inView).toEqual({ ...seen, screens: ["trip"] });

    await pick("trip", FRIDAY);
    const pointing = await send("Bigger");
    expect(pointing.pointed).toHaveLength(1);
    expect(pointing).not.toHaveProperty("inView");

    await app.click(CLOSE);
    await app.until(`!document.querySelector('${CANVAS}')`, "the closed tab");
    expect(await send("Thanks")).not.toHaveProperty("inView");
  }, 180_000);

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
    expect(await app.evaluate(`document.querySelector('${COMPOSER}').value`)).toBe("Bigger, please");
  }, 120_000);

  it("goes back one step with each Escape: the part, then its Screen", async () => {
    await open();
    await pick("trip", FRIDAY);
    await pick("trip", FRIDAY);
    await app.press("Escape");
    expect(await chips()).toEqual(["Trip"]);
    await app.press("Escape");
    expect(await chips()).toEqual([]);
    expect(await isOpen()).toBe(true);
    await app.click(CLOSE);
    await app.until(`!document.querySelector('${CANVAS}')`, "the closed tab");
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
