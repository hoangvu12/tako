import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { DESIGN_ID, tripsCard } from "./chat-gallery/design-samples.ts";
import { startJob } from "./design-job-player.ts";
import { changeJob, ferryJob, sharedPartsJob } from "./design-jobs.ts";
import { CANVAS, CARD, openDesignsApp, SURFACE, type DesignsApp, type Frame } from "./designs-app.ts";
import { designId } from "./kept-designs.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the live Design card: set TAKO_UI_E2E=1 to run it in an isolated browser");

const DRAWING_FILES = /\.wasm$/;
const ASKED = "message Can you design it? Somet";
const SLOW = 0.1;
const [TODAY_TO_TRIP, SCREEN_W] = [470, 390];
const range = (values: number[]) => Math.max(...values) - Math.min(...values);

describe.skipIf(!enabled)("the card of a Design a bot works on", () => {
  let app: DesignsApp;
  beforeAll(async () => { app = await openDesignsApp(); }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);
  afterEach(() => { expect(app.errors.splice(0)).toEqual([]); });

  const ferry = (cardId = "job", designId = DESIGN_ID) => startJob(app, ferryJob(designId, app.botId), cardId);
  const surfaces = (within = "") => app.evaluate(`document.querySelectorAll('${within} canvas').length`) as Promise<number>;
  const isLive = (within = CARD) => app.until(`document.querySelector('${within} [data-live-stage=shown]')`, "the live drawing");
  const isAtRest = (place = 0) => app.until(`(() => { const card = document.querySelectorAll('${CARD}')[${place}]; return card.innerText.includes("Done") && !card.querySelector("canvas") && card.querySelector("img")?.naturalWidth; })()`, "the finished card");
  const cursorIsAtItsLastPart = async () => {
    await app.until(`(() => {
      const place = document.querySelector('${CANVAS} [data-worker-cursor=shown]')?.style.translate, seen = window.__cursor ??= {};
      if (seen.place !== place) Object.assign(seen, { place, since: performance.now() });
      return place && performance.now() - seen.since > 1000;
    })()`, "the bot's cursor at its last part");
    await app.settled();
  };
  const film = (pageClockMs: number) => app.evaluate(`window.__film = window.__recordFrames(${pageClockMs}); true`);
  const filmed = () => app.evaluate("window.__film") as Promise<Frame[]>;
  const topsOf = (frames: Frame[], name: string) => frames.flatMap(({ marks }) => marks[name]?.y ?? []);

  const countSurfaces = () => app.evaluate(`(() => {
    window.__mostSurfaces = 0;
    (function look() { window.__mostSurfaces = Math.max(window.__mostSurfaces, document.querySelectorAll("canvas:not([data-morph-layer] *)").length); requestAnimationFrame(look); })();
  })()`);
  const countLooks = () => app.evaluate(`(() => {
    window.__looks = 0;
    const paper = Object.assign(document.createElement("canvas"), { width: 96, height: 60 }).getContext("2d", { willReadFrequently: true });
    let before;
    (function look() {
      const drawing = document.querySelector("[data-live-stage=shown] canvas");
      if (drawing?.width) {
        paper.clearRect(0, 0, 96, 60);
        paper.drawImage(drawing, 0, 0, 96, 60);
        const now = paper.getImageData(0, 0, 96, 60).data;
        if (before && now.some((value, i) => Math.abs(value - before[i]) > 24)) { window.__looks++; before = now; }
        before ??= now;
      }
      requestAnimationFrame(look);
    })();
  })()`);

  it("draws while the bot works and ends on its stored picture, and the chat never jumps", async () => {
    await app.load({ graphics: true, talk: "asked" });
    const job = ferry();
    await app.slowTo(SLOW);
    await film(600);
    await job.next();
    const arrival = topsOf(await filmed(), ASKED);
    await app.slowTo(1);
    await app.settled();
    const steps = arrival.slice(1).map((top, i) => Math.abs(top - arrival[i]!));
    expect(range(arrival)).toBeGreaterThan(200);
    expect(Math.max(...steps)).toBeLessThan(range(arrival) / 4);

    await isLive();
    await film(16_000);
    await job.playAll(5);
    await isAtRest();
    const frames = await filmed();
    expect(range(topsOf(frames, ASKED))).toBe(0);
    expect(frames.length).toBeGreaterThan(100);

    const picture = () => app.evaluate(`document.querySelector('${CARD} img').src`);
    const first = await picture();
    const change = startJob(app, changeJob(app.design!), "change");
    await change.next();
    await app.until(`document.querySelectorAll('${CARD}')[1]?.querySelector("[data-live-stage=shown]")`, "the live drawing of the next job");
    await change.playAll(5);
    await isAtRest(1);
    expect(await picture()).toBe(first);
    expect(await app.evaluate(`document.querySelectorAll('${CARD}')[1].querySelector("img").src`)).not.toBe(first);
  }, 180_000);

  it("shows a change of a Shared part, names a Screen that has one, and ends on its picture", async () => {
    await app.load({ graphics: true, talk: "asked" });
    const job = startJob(app, sharedPartsJob(DESIGN_ID, app.botId), "shared-parts");
    await job.next();
    await isLive();
    await job.next();
    await app.until(`document.querySelector('${CARD}').innerText.includes("Thinking")`, "a pause");
    await countLooks();
    await job.next();
    await app.until(`/Fixing (Today|Tickets)/.test(document.querySelector('${CARD}').innerText)`, "the word for the change");
    expect(await app.evaluate("window.__looks")).toBeGreaterThan(0);
    await job.playAll(5);
    await isAtRest();
  }, 120_000);

  it("draws on one surface, however many cards there are, and on none out of sight", async () => {
    await app.load({ graphics: true, talk: "asked", height: 640 });
    await countSurfaces();
    const ids = Array.from({ length: 20 }, (_, i) => designId(i));
    for (const id of ids) await ferry(`card-${id}`, id).next();
    const card = (id: string) => `[data-design-card="${id}"]`;
    await isLive(card(ids[19]!));
    expect(await surfaces("[data-design-card]")).toBe(1);

    await app.evaluate(`document.querySelector('${card(ids[8]!)}').scrollIntoView({ block: "center" })`);
    await app.until(`!document.querySelector('${card(ids[19]!)} canvas') && document.querySelector("[data-live-stage=shown]")`, "a drawing in the cards on screen");
    expect(await surfaces("[data-design-card]")).toBe(1);
    await app.evaluate(`document.querySelector('[data-chat-bubble]').scrollIntoView({ block: "end" })`);
    await app.until(`!document.querySelector("canvas")`, "a chat without drawings");

    await app.evaluate(`document.querySelector('${card(ids[19]!)}').scrollIntoView({ block: "end" })`);
    await isLive(card(ids[19]!));
    await app.evaluate(`document.querySelector('${card(ids[19]!)}').click()`);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the open Canvas");
    await app.settled();
    expect(await app.evaluate("window.__mostSurfaces")).toBe(2);
  }, 180_000);

  it.each([["moves", false], ["cuts with reduced motion", true]] as const)("%s", async (_, reducedMotion) => {
    await app.load({ graphics: true, talk: "asked", reducedMotion });
    const job = ferry();
    await job.next();
    await isLive();
    await countLooks();
    const blocks = 3;
    for (let block = 0; block < blocks; block++) {
      await job.next();
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const looks = await app.evaluate("window.__looks") as number;
    if (reducedMotion) expect(looks).toBeLessThanOrEqual(2 * blocks);
    else expect(looks).toBeGreaterThan(4 * blocks);
    expect(looks).toBeGreaterThan(0);
  }, 120_000);

  it("shows stored pictures where drawing would be slow", async () => {
    await app.load({ talk: "asked" });
    await countSurfaces();
    const job = ferry();
    await job.next();
    await app.until(`document.querySelector('${CARD}')`, "the card");
    await job.playAll(5);
    await isAtRest();
    expect(await app.evaluate("window.__mostSurfaces")).toBe(0);
    expect(app.asked(DRAWING_FILES)).toBe(false);
  }, 120_000);

  it("leaves the open Canvas to the person", async () => {
    await app.load({ graphics: true, talk: "asked" });
    const job = ferry();
    await job.next();
    await app.until(`document.querySelector('${CARD}')`, "the card");
    await app.settled();
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
    const screen = `[data-canvas-screen="${app.design!.screens[0]!}"]`;
    const before = await app.box(screen);
    for (let block = 0; block < 5; block++) await job.next();
    await app.until(`document.querySelector('${CANVAS} [data-worker-cursor=shown]')`, "the bot's cursor");
    expect(await app.box(screen)).toEqual(before);

    const { x, y, width, height } = await app.box(SURFACE);
    const from = { x: x + width / 2, y: y + height / 2 };
    const mouse = (type: string, moved: number) => app.request("Input.dispatchMouseEvent", { type, x: from.x + moved, y: from.y + moved, button: "left", buttons: 1, clickCount: 1 });
    await app.move(from.x, from.y);
    await mouse("mousePressed", 0);
    await mouse("mouseMoved", 40);
    for (let block = 0; block < 3; block++) await job.next();
    await mouse("mouseMoved", 90);
    await mouse("mouseReleased", 90);
    const after = await app.box(screen);
    expect(after.x - before.x).toBeCloseTo(90, 0);
    expect(after.y - before.y).toBeCloseTo(90, 0);
    expect(after.width).toBeCloseTo(before.width, 3);
  }, 120_000);

  it("keeps the bot's name whole at the edge of the Canvas", async () => {
    await app.load({ graphics: true, talk: "asked" });
    const job = ferry();
    await job.next();
    await app.until(`document.querySelector('${CARD}')`, "the card");
    await app.settled();
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    for (let block = 0; block < 5; block++) await job.next();
    await cursorIsAtItsLastPart();
    const arrow = () => app.box(`${CANVAS} [data-worker-cursor=shown] svg`), name = () => app.box(`${CANVAS} [data-worker-name]`);
    const surface = await app.box(SURFACE), edge = surface.x + surface.width;
    const [inTheOpen, start] = [await name(), await arrow()];
    expect(inTheOpen.x).toBeCloseTo(start.x + start.width - 3, 0);

    const middle = { x: surface.x + surface.width / 2, y: surface.y + surface.height / 2 };
    await app.drag(middle, { x: middle.x + edge - 30 - start.x, y: middle.y });
    await app.settled();
    expect((await arrow()).x).toBeCloseTo(edge - 30, 0);
    const atTheEdge = await name();
    expect(atTheEdge.width).toBeCloseTo(inTheOpen.width, 0);
    expect(atTheEdge.x + atTheEdge.width).toBeLessThan(edge);
  }, 120_000);

  it("tells on the open Canvas at once that a Design was deleted", async () => {
    await app.load();
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.frame({ kind: "design.deleted", botId: app.botId, designId: DESIGN_ID });
    await app.until(`document.querySelector('${CANVAS}').innerText.includes("This design was deleted")`, "word of the deleted Design");
  }, 120_000);

  it("opens the Canvas at its own Screens, and says when one is gone", async () => {
    await app.load();
    const older = { ...tripsCard(app.botId, "done"), screens: [{ id: "trip", name: "Trip" }, { id: "map", name: "Map" }] };
    await app.say("older", { kind: "design", role: "bot", design: older });
    await app.until(`document.querySelectorAll('${CARD}').length === 2`, "the older card");
    await app.settled();
    await app.evaluate(`document.querySelectorAll('${CARD}')[1].click()`);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
    const surface = await app.box(SURFACE), trip = await app.box("[data-canvas-screen=trip]"), today = await app.box("[data-canvas-screen=today]");
    const zoom = (trip.x - today.x) / TODAY_TO_TRIP;
    expect(trip.x + (SCREEN_W / 2) * zoom).toBeCloseTo(surface.x + surface.width / 2, 0);
    expect(zoom).toBeGreaterThan(0.75);
    expect(await app.evaluate(`document.querySelector('${CANVAS}').innerText`)).toContain("Map");
  }, 120_000);
});
