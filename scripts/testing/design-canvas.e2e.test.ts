import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { BUNDLED_FONTS } from "../../packages/shared/design-drawing/fonts.ts";
import { CANVAS, CARD, COMPOSER, openDesignsApp, SURFACE, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.DUSK_UI_E2E === "1";
if (!enabled) console.log("skipping the Canvas: set DUSK_UI_E2E=1 to run it in an isolated browser");

const CLOSE = '[aria-label="Close the canvas"]';
const PILL = "[data-chathead-pill]";
const BOT_SETTINGS = '[data-palette-row="cmd:bot-settings"]';
const DRAWING_FILES = /\.wasm$/;
const [TODAY_TO_TRIP, SCREEN_W, SCREEN_H] = [470, 390, 844];

describe.skipIf(!enabled)("a Design in the chat", () => {
  let app: DesignsApp;
  beforeAll(async () => { app = await openDesignsApp(); }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);
  afterEach(() => { expect(app.errors.splice(0)).toEqual([]); });

  const open = async () => {
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
  };
  const closed = async () => {
    await app.until(`!document.querySelector("[data-canvas-column]")`, "the closed Canvas");
    await app.settled();
  };
  const view = async () => {
    const today = await app.box("[data-canvas-screen=today]"), trip = await app.box("[data-canvas-screen=trip]");
    return { x: today.x, y: today.y + today.height, zoom: (trip.x - today.x) / TODAY_TO_TRIP };
  };
  const zoom = async () => (await view()).zoom;
  const width = async (selector: string) => Math.round((await app.box(selector)).width);
  const visible = (selector: string) => app.evaluate(`(() => { const box = document.querySelector('${selector}')?.getBoundingClientRect(); return Boolean(box?.width) && box.right > 0 && box.left < innerWidth; })()`);
  const held = () => app.evaluate(`(() => { const field = document.querySelector('${COMPOSER}'); return { text: field.value, from: field.selectionStart, to: field.selectionEnd, focused: document.activeElement === field }; })()`);

  it("opens from its card, moves under the pointer and closes with Escape", async () => {
    await app.load();
    await app.until(`document.querySelector('${CARD} img').naturalWidth > 0`, "the card's picture");
    const { x, y } = await app.box(CARD);
    await app.move(x + 20, y + 20);
    await delay(1000);
    expect(app.asked(DRAWING_FILES)).toBe(false);

    await open();
    expect(app.asked(DRAWING_FILES)).toBe(true);
    const surface = await app.box(SURFACE);
    const first = await view();
    expect(first.x).toBeGreaterThan(surface.x);
    expect(first.x + (TODAY_TO_TRIP * 2 + SCREEN_W) * first.zoom).toBeLessThan(surface.x + surface.width);

    const middle = { x: surface.x + surface.width / 2, y: surface.y + surface.height / 2 };
    await app.drag(middle, { x: middle.x - 120, y: middle.y + 60 });
    const dragged = await view();
    expect(dragged.x - first.x).toBeCloseTo(-120, 0);
    expect(dragged.y - first.y).toBeCloseTo(60, 0);
    await app.drag({ x: surface.x + 8, y: middle.y }, { x: surface.x - 200, y: middle.y });
    for (const x of [40, 160]) await app.move(surface.x + x, middle.y);
    expect(await view()).toEqual(dragged);

    await app.wheel(middle, { x: 40, y: 90 });
    await expect.poll(async () => Math.round((await view()).y - dragged.y)).toBe(-90);
    expect((await view()).x - dragged.x).toBeCloseTo(-40, 0);

    const before = await view();
    const under = (at: { x: number; y: number }, from: typeof before) => [(at.x - from.x) / from.zoom, (at.y - from.y) / from.zoom] as const;
    const pointer = { x: surface.x + 260, y: surface.y + 300 };
    await app.wheel(pointer, { y: -300 }, true);
    await expect.poll(zoom).toBeGreaterThan(before.zoom * 1.5);
    const zoomed = await view();
    expect(under(pointer, zoomed)[0]).toBeCloseTo(under(pointer, before)[0], -0.5);
    expect(under(pointer, zoomed)[1]).toBeCloseTo(under(pointer, before)[1], -0.5);
    for (let turns = 0; turns < 12; turns++) await app.wheel(pointer, { y: 1000 }, true);
    await expect.poll(zoom).toBeCloseTo(0.05, 3);
    for (let turns = 0; turns < 12; turns++) await app.wheel(pointer, { y: -1000 }, true);
    await expect.poll(() => app.evaluate(`document.querySelector("[data-canvas-fit]").textContent`)).toBe("400%");

    await app.click("[data-canvas-fit]");
    await expect.poll(async () => { const now = await view(); return Math.abs(now.x - first.x) + Math.abs(now.zoom - first.zoom); }).toBeLessThan(0.01);
    const trip = { x: first.x + (TODAY_TO_TRIP + SCREEN_W / 2) * first.zoom, y: first.y + (SCREEN_H / 2) * first.zoom };
    await app.doubleClick(trip);
    await expect.poll(zoom).toBeGreaterThan(first.zoom * 1.05);
    await expect.poll(async () => { const now = await view(); return Math.abs(now.x + (TODAY_TO_TRIP + SCREEN_W / 2) * now.zoom - middle.x); }).toBeLessThan(1);

    await app.press("Escape");
    expect(await visible(CANVAS)).toBe(true);
    await app.press("Escape");
    await closed();
    expect(await app.evaluate(`document.activeElement === document.querySelector('${COMPOSER}')`)).toBe(true);
  }, 120_000);

  it.each([["comfortable", 288], ["avatars", 80]] as const)("takes the room the sidebar leaves, and leaves the sidebar as the person has it: %s", async (sidebar, own) => {
    await app.load({ sidebar });
    await open();
    expect(await width("[data-sidebar]")).toBe(own);
    expect(await width("main")).toBe(372);
    expect(await app.box(CANVAS)).toEqual({ x: own + 372, y: 0, width: 1440 - own - 372, height: 900 });
    await app.click(CLOSE);
    await closed();
    expect(await width("[data-sidebar]")).toBe(own);

    await open();
    await app.reload();
    expect(await visible("[data-canvas-column]")).toBe(false);
    expect(await width("[data-sidebar]")).toBe(own);
  }, 120_000);

  it("goes beside the chat or over it as the person turns the sidebar", async () => {
    await app.load({ width: 1200 });
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 288, y: 0, width: 912, height: 900 });
    await app.click("[data-sidebar-toggle]");
    await app.settled();
    expect(await app.box(CANVAS)).toEqual({ x: 452, y: 0, width: 748, height: 900 });
    expect(await width("main")).toBe(372);
    await app.click("[data-sidebar-toggle]");
    await app.settled();
    expect(await app.box(CANVAS)).toEqual({ x: 288, y: 0, width: 912, height: 900 });
  }, 120_000);

  it("covers the chat where three columns don't fit, and the whole window where the sidebar is hidden", async () => {
    await app.load({ width: 900 });
    const chat = await app.box("main");
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 288, y: 0, width: 612, height: 900 });
    await app.press("Escape");
    await closed();
    expect(await app.box("main")).toEqual(chat);

    await app.resize(600, 900);
    expect(await visible("[data-sidebar]")).toBe(false);
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 0, y: 0, width: 600, height: 900 });
    await app.click(CLOSE);
    await closed();
    expect(await visible("[data-sidebar]")).toBe(false);
    expect((await app.box("main")).width).toBe(600);
  }, 120_000);

  it("keeps the message being written, its caret and the place in the chat", async () => {
    await app.load({ height: 640 });
    await app.click(COMPOSER);
    await app.type("Make the trip Screen lighter");
    for (let step = 0; step < 8; step++) await app.press("ArrowLeft");
    const draft = { text: "Make the trip Screen lighter", from: 20, to: 20, focused: true };
    expect(await held()).toEqual(draft);
    await open();
    expect(await held()).toEqual(draft);
    await app.press("Escape");
    await closed();
    expect(await held()).toEqual(draft);

    const chat = await app.box("main");
    await app.wheel({ x: chat.x + chat.width / 2, y: 300 }, { y: -150 });
    await app.settled();
    const place = () => app.evaluate(`(() => { const row = [...document.querySelectorAll("[data-chat-bubble]")].find((one) => one.textContent.startsWith("It is. A small app")); return Math.round(row.getBoundingClientRect().top); })()`);
    const before = await place();
    await open();
    const beside = await place();
    expect(beside).toBeGreaterThan(-200);
    expect(beside).toBeLessThan(600);
    await app.press("Escape");
    await closed();
    expect(Math.abs((await place()) - before)).toBeLessThanOrEqual(1);
    expect(await held()).toEqual(draft);
  }, 120_000);

  it("closes a menu with the first Escape and the Canvas with the next", async () => {
    await app.load();
    await open();
    await app.click("[data-sidebar-account]");
    await app.until(`document.querySelector("[role=menu]")`, "the menu");
    await app.press("Escape");
    await app.until(`!document.querySelector("[role=menu]")`, "the closed menu");
    expect(await visible(CANVAS)).toBe(true);

    await app.click(COMPOSER);
    await app.type("@");
    await app.until(`document.querySelector("[role=listbox]")`, "the list of names");
    await app.press("Escape");
    await app.until(`!document.querySelector("[role=listbox]")`, "the closed list");
    expect(await visible(CANVAS)).toBe(true);
    await app.press("Escape");
    await closed();
  }, 120_000);

  it("keeps the view where it is when the bot changes the Design", async () => {
    await app.load();
    await open();
    const surface = await app.box(SURFACE);
    const middle = { x: surface.x + surface.width / 2, y: surface.y + surface.height / 2 };
    await app.wheel(middle, { y: -200 }, true);
    await app.drag(middle, { x: middle.x + 90, y: middle.y - 40 });
    const looked = await view();
    const design = app.design!;
    app.design = { ...design, revision: design.revision + 1, screens: [...design.screens, "map"], nodes: { ...design.nodes, map: { id: "map", type: "frame", name: "Map", left: 1410, top: 0, width: 390, height: 844, background: "#dfeee0" } } };
    await app.change({ revision: design.revision + 1, state: "working" });
    await app.until(`document.querySelector("[data-canvas-screen=map]")`, "the new Screen");
    expect(await view()).toEqual(looked);
  }, 120_000);

  it("keeps the view where it is when a font comes late, and then fits the Screen it made wider", async () => {
    await app.load();
    const design = app.design!;
    app.design = { ...design, screens: [...design.screens, "sign"], nodes: { ...design.nodes,
      sign: { id: "sign", type: "frame", name: "Sign", left: 1410, top: 0, background: "#dfeee0", children: ["words"] },
      words: { id: "words", type: "text", text: "Friday to Sunday, two nights at the lake with friends", fontSize: 40, fontFamily: "Late Mono", fonts: "late-mono_1.0.0_wght-normal:latin" },
    } };
    let come!: (font: Uint8Array) => void;
    app.files.set("late-mono_1.0.0_wght-normal_latin.woff2", new Promise((resolve) => { come = resolve; }));
    await open();
    const roomForName = () => app.evaluate(`document.querySelector("[data-canvas-screen=sign]").style.maxWidth`);
    const first = await view(), room = await roomForName();

    come(readFileSync(join(import.meta.dirname, "../../node_modules", BUNDLED_FONTS["geist-mono-latin"]!)));
    await expect.poll(roomForName).not.toBe(room);
    expect(await view()).toEqual(first);
    await app.click("[data-canvas-fit]");
    await expect.poll(zoom).toBeLessThan(first.zoom * 0.95);
  }, 120_000);

  it("says that a Design is gone, and offers another try when it can't be read", async () => {
    await app.load();
    app.unreadable = true;
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS}')?.innerText.includes("Couldn't open Weekend trips")`, "word of the failure");
    app.unreadable = false;
    await app.settled();
    await app.click(`${CANVAS} [role=status] button`);
    await app.until(`document.querySelector("[data-canvas-screen]")`, "the Design after another try");
    await app.press("Escape");
    await closed();

    app.design = null;
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS}')?.innerText.includes("This design was deleted")`, "word of the deleted Design");
  }, 120_000);

  it("opens, moves and closes by keyboard, and hands the keyboard back to the card", async () => {
    await app.load();
    await app.evaluate(`document.querySelector('${CARD}').focus()`);
    await app.press("Enter");
    await app.until(`document.querySelector("[data-canvas-screen]")`, "the Design on the Canvas");
    await app.settled();
    const first = await view();
    await app.press("+", "Equal");
    await expect.poll(zoom).toBeCloseTo(first.zoom * 1.35, 2);
    await app.press("0", "Digit0");
    await expect.poll(zoom).toBeCloseTo(first.zoom, 3);
    await app.press("ArrowRight");
    await expect.poll(async () => Math.round((await view()).x - first.x)).toBe(-64);
    await app.press("Escape");
    await closed();
    expect(await app.evaluate(`document.activeElement === document.querySelector('${CARD}')`)).toBe(true);
  }, 120_000);

  it("changes places at once with reduced motion", async () => {
    await app.load({ reducedMotion: true });
    await app.click(CARD);
    expect((await app.box(CANVAS)).x).toBe(660);
    await app.press("Escape");
    expect(await app.evaluate(`Boolean(document.querySelector("[data-canvas-column]"))`)).toBe(false);
    expect(await width("[data-sidebar]")).toBe(288);
  }, 120_000);

  it("opens over the bot's panel, whose button uncovers it", async () => {
    await app.load();
    await app.click(PILL);
    await app.settled();
    const panel = await app.box("[data-panel-slot]");
    await open();
    expect(await app.evaluate(`document.querySelector('${PILL}').getAttribute("aria-expanded")`)).toBe("false");
    await app.click(PILL);
    await closed();
    expect(await app.evaluate(`document.querySelector('${PILL}').getAttribute("aria-expanded")`)).toBe("true");
    expect(await app.box("[data-panel-slot]")).toEqual(panel);
  }, 120_000);

  it("makes room for the page of the bot's panel that a link opens, also with the panel already open behind it", async () => {
    await app.load();
    await app.click(PILL);
    await app.settled();
    for (const _link of ["the first time", "again"]) {
      await open();
      await app.press("k", "KeyK", true);
      await app.until(`document.querySelector("[data-command-palette]")`, "the search");
      await app.type("Bot settings");
      await app.until(`document.querySelector('${BOT_SETTINGS}')`, "the found page");
      await app.evaluate(`document.querySelector('${BOT_SETTINGS}').click()`);
      await closed();
      expect(await visible("[data-panel-slot]")).toBe(true);
    }
  }, 120_000);

  it("only shows its picture in the phone app", async () => {
    await app.load({ phone: true, width: 390, height: 844 });
    await app.until(`document.querySelector('${CARD} img').naturalWidth > 0`, "the card's picture");
    await app.click(CARD);
    await app.settled();
    expect(await app.evaluate(`Boolean(document.querySelector("[data-canvas-column]"))`)).toBe(false);
    expect(await app.evaluate(`document.querySelector('${CARD}').closest("button")`)).toBeNull();
  }, 120_000);
});
