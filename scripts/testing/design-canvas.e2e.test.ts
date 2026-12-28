import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { BUNDLED_FONTS } from "../../packages/shared/design-drawing/fonts.ts";
import { CANVAS, canvasView, CARD, CLOSE, COMPOSER, openDesignsApp, SCREEN_H, SCREEN_W, SURFACE, TODAY_TO_TRIP, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the Canvas: set TAKO_UI_E2E=1 to run it in an isolated browser");

const BAR = 60;
const PAST_THE_DIVIDER = 14;
const PILL = "[data-chathead-pill]";
const BOT_SETTINGS = '[data-palette-row="cmd:bot-settings"]';
const DRAWING_FILES = /\.wasm$/;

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
    await app.until(`!document.querySelector('${CANVAS}')`, "the closed tab");
    await app.settled();
  };
  const view = () => canvasView(app);
  const zoom = async () => (await view()).zoom;
  const width = async (selector: string) => Math.round((await app.box(selector)).width);
  const visible = (selector: string) => app.evaluate(`(() => { const box = document.querySelector('${selector}')?.getBoundingClientRect(); return Boolean(box?.width) && box.right > 0 && box.left < innerWidth; })()`);
  const held = () => app.evaluate(`(() => { const field = document.querySelector('${COMPOSER}'); return { text: field.value, from: field.selectionStart, to: field.selectionEnd, focused: document.activeElement === field }; })()`);

  it("opens from its card and moves under the pointer", async () => {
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
    await app.drag({ x: surface.x + PAST_THE_DIVIDER, y: middle.y }, { x: surface.x - 200, y: middle.y });
    for (const x of [40, 160]) await app.move(surface.x + x, middle.y);
    expect(await view()).toEqual(dragged);

    await app.wheel(middle, { x: 40, y: 90 });
    await expect.poll(async () => Math.round((await view()).y - dragged.y)).toBe(-90);
    expect((await view()).x - dragged.x).toBeCloseTo(-40, 0);

    const before = await view();
    const under = (at: { x: number; y: number }, from: typeof before) => [(at.x - from.x) / from.zoom, (at.y - from.y) / from.zoom] as const;
    const pointer = { x: surface.x + 260, y: surface.y + 300 };
    await app.wheel(pointer, { y: -300 }, true);
    await expect.poll(zoom).toBeCloseTo(before.zoom * Math.exp(0.66), 3);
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

  }, 120_000);

  describe("zooming with a wheel", () => {
    let middle: { x: number; y: number };
    let first: number;
    beforeEach(async () => {
      await app.load();
      await open();
      const { x, y, width, height } = await app.box(SURFACE);
      middle = { x: x + width / 2, y: y + height / 2 };
      first = await zoom();
    });
    const zoomsOnTheWayTo = async (target: number, deltaY: number) => {
      const from = await zoom();
      await app.evaluate(`{ const left = (id) => document.querySelector("[data-canvas-screen=" + id + "]").getBoundingClientRect().left, zooms = window.__zooms = [], look = () => { zooms.push((left("trip") - left("today")) / ${TODAY_TO_TRIP}); if (window.__zooms === zooms) requestAnimationFrame(look); }; look(); }`);
      await app.wheel(middle, { y: deltaY }, true);
      await expect.poll(zoom).toBeCloseTo(target, 3);
      const seen: number[] = await app.evaluate("window.__zooms");
      return seen.filter((one) => one > from * 1.002 && one < target * 0.998);
    };

    it("glides where a mouse's notches lead, and follows a trackpad's quick pinch at once", async () => {
      const notched = first * Math.exp(0.66);
      expect(await zoomsOnTheWayTo(notched, -300)).not.toEqual([]);
      await delay(400);
      expect(await zoomsOnTheWayTo(notched * Math.exp(0.2), -20)).toEqual([]);
    }, 120_000);

    it("takes a small step into a glide", async () => {
      await app.wheel(middle, { y: -100 }, true);
      await app.wheel(middle, { y: -5 }, true);
      await expect.poll(zoom).toBeCloseTo(first * Math.exp(0.22 + 0.05), 3);
    }, 120_000);

    it("moves all the while large steps keep coming", async () => {
      const steps: Promise<void>[] = [];
      for (let sent = 0; sent < 30; sent++) {
        steps.push(app.wheel(middle, { y: -60 }, true));
        await delay(16);
      }
      await Promise.all(steps);
      expect(await zoom()).toBeGreaterThan(first * 2);
    }, 120_000);
  });

  it.each([["comfortable", 288], ["avatars", 80]] as const)("takes half of the room the sidebar leaves, and leaves the sidebar as the person has it: %s", async (sidebar, own) => {
    await app.load({ sidebar });
    await open();
    expect(await width("[data-sidebar]")).toBe(own);
    const half = (1440 - own) / 2;
    expect(await width("main")).toBe(half);
    expect(await app.box(CANVAS)).toEqual({ x: own + half, y: BAR, width: half, height: 900 - BAR });
    await app.click(CLOSE);
    await closed();
    expect(await width("[data-sidebar]")).toBe(own);

    await open();
    await app.reload();
    expect(await visible(CANVAS)).toBe(true);
    expect(await width("[data-sidebar]")).toBe(own);
  }, 120_000);

  it("stays fitted to its room in full screen and back, until the person moves the view", async () => {
    await app.load();
    await open();
    const turnsFullScreen = async () => {
      await app.click("[data-side-expand]");
      await app.settled();
      await delay(500);
    };
    const half = await zoom();
    await turnsFullScreen();
    const whole = await zoom();
    expect(whole).toBeGreaterThan(half * 1.2);
    await app.click("[data-canvas-fit]");
    await delay(500);
    expect(await zoom()).toBeCloseTo(whole, 3);
    await turnsFullScreen();
    expect(await zoom()).toBeCloseTo(half, 3);

    const { x, y } = await app.box(SURFACE);
    await app.wheel({ x: x + 200, y: y + 200 }, { y: 90 });
    await turnsFullScreen();
    expect(await zoom()).toBeCloseTo(half, 3);
  }, 120_000);

  it("keeps half of the room as the person turns the sidebar", async () => {
    await app.load({ width: 1200 });
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 744, y: BAR, width: 456, height: 900 - BAR });
    await app.click("[data-sidebar-toggle]");
    await app.settled();
    expect(await app.box(CANVAS)).toEqual({ x: 640, y: BAR, width: 560, height: 900 - BAR });
    await app.click("[data-sidebar-toggle]");
    await app.settled();
    expect(await app.box(CANVAS)).toEqual({ x: 744, y: BAR, width: 456, height: 900 - BAR });
  }, 120_000);

  it("keeps the chat's least width in a small window, and covers the whole one where the sidebar is hidden", async () => {
    await app.load({ width: 900 });
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 540, y: BAR, width: 360, height: 900 - BAR });
    expect(await width("main")).toBe(300);
    await app.click(CLOSE);
    await closed();
    expect(await width("main")).toBe(300);

    await app.click(PILL);
    await app.resize(600, 900);
    expect(await visible("[data-sidebar]")).toBe(false);
    await open();
    expect(await app.box(CANVAS)).toEqual({ x: 0, y: BAR, width: 600, height: 900 - BAR });
    await app.click("[data-side-hide]");
    await closed();
    expect(await visible("[data-sidebar]")).toBe(false);
    expect(await width("main")).toBe(600);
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
    await app.click(CLOSE);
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
    await app.click(CLOSE);
    await closed();
    expect(Math.abs((await place()) - before)).toBeLessThanOrEqual(1);
    expect(await held()).toEqual(draft);
  }, 120_000);

  it("leaves Escape to menus and lists", async () => {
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

  it("leaves out the names of Screens too small for one, except the one the keyboard is on", async () => {
    await app.load();
    await open();
    const names = () => app.evaluate(`[...document.querySelectorAll("[data-canvas-screen]")].filter((name) => getComputedStyle(name).opacity === "1").map((name) => name.dataset.canvasScreen)`);
    expect(await names()).toEqual(["today", "trip", "packing"]);
    const surface = await app.box(SURFACE);
    for (let turns = 0; turns < 12; turns++) await app.wheel({ x: surface.x + surface.width / 2, y: surface.y + surface.height / 2 }, { y: 1000 }, true);
    await expect.poll(names).toEqual([]);
    await app.evaluate(`document.querySelector('${SURFACE}').focus()`);
    await app.press("Tab");
    await expect.poll(names).toEqual(["today"]);
    await app.press("Enter");
    await expect.poll(names).toEqual(["today", "trip", "packing"]);
  }, 120_000);

  it("shows the drawing and its zoom buttons in the first frame when it is opened again", async () => {
    await app.load();
    const seen = `(() => {
      const canvas = document.querySelector('${SURFACE} canvas'), small = new OffscreenCanvas(60, 60).getContext("2d");
      if (canvas.width) small.drawImage(canvas, 0, 0, 60, 60);
      return {
        isDrawn: small.getImageData(0, 0, 60, 60).data.some((value) => value > 0),
        isCovered: Boolean(document.querySelector("[data-canvas-cover]")),
        zoom: document.querySelector("[data-canvas-fit]")?.textContent,
        buttons: [...document.querySelectorAll('${CANVAS} button:enabled')].map((one) => one.ariaLabel ?? one.textContent),
      };
    })()`;
    const inTheFirstFrame = (press: string) => app.evaluate(`new Promise((done) => {
      document.querySelector(${JSON.stringify(press)}).click();
      requestAnimationFrame(() => done(${seen}));
    })`);
    await open();
    await app.until(`!document.querySelector("[data-canvas-cover]")`, "the drawing");
    const shown = await app.evaluate(seen);
    expect(shown).toMatchObject({ isDrawn: true, zoom: expect.stringMatching(/^\d+%$/) });

    await app.click("[data-side-tab=bot]");
    await closed();
    expect(await inTheFirstFrame("[data-side-tab=design] [role=tab]")).toEqual(shown);
  }, 120_000);

  it("shows what the bot changed meanwhile when it is opened again, drawn as on a first opening", async () => {
    await app.load();
    const picture = async () => {
      await app.settled();
      await delay(700);
      const { x, y, width, height } = await app.box(SURFACE);
      return (await app.request("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: 1 } })).data as string;
    };
    await open();
    const before = await picture();
    await app.click(CLOSE);
    await closed();
    const trip = app.design!.nodes.trip!;
    app.design = { ...app.design!, revision: app.design!.revision + 1, nodes: { ...app.design!.nodes, trip: { ...trip, background: "#d04030" } as typeof trip } };
    const { screens, nodes: _nodes, ...summary } = app.design;
    await app.frame({ kind: "design.changed", botId: app.botId, design: { ...summary, screens: screens.length } });
    await open();
    const again = await picture();
    expect(again).not.toBe(before);
    const { design } = app;
    await app.load();
    app.design = design;
    await open();
    expect(again).toBe(await picture());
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
    await app.click(CLOSE);
    await closed();

    await app.frame({ kind: "design.deleted", botId: app.botId, designId: app.design!.id });
    app.design = null;
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS}')?.innerText.includes("This design was deleted")`, "word of the deleted Design");
  }, 120_000);

  it("opens and moves by keyboard", async () => {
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
  }, 120_000);

  it("changes places at once with reduced motion", async () => {
    await app.load({ reducedMotion: true });
    await app.slowTo(0.01);
    await app.click(CARD);
    await expect.poll(async () => (await app.box("[data-side-column]")).x).toBe(864);
    await app.click(CLOSE);
    await expect.poll(() => width("main")).toBe(576);
    await app.slowTo(1);
    expect(await width("[data-sidebar]")).toBe(288);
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
    expect(await app.evaluate(`Boolean(document.querySelector("[data-side-column]"))`)).toBe(false);
    expect(await app.evaluate(`document.querySelector('${CARD}').closest("button")`)).toBeNull();
  }, 120_000);
});
