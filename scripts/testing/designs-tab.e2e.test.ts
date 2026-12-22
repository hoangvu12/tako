import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { CANVAS, openDesignsApp, type DesignsApp, type Look } from "./designs-app.ts";
import { designId, keptDesigns, type KeptDesigns } from "./kept-designs.ts";

const enabled = process.env.DUSK_UI_E2E === "1";
if (!enabled) console.log("skipping the Designs tab: set DUSK_UI_E2E=1 to run it in an isolated browser");

const PILL = "[data-chathead-pill]";
const TAB = "[data-panel-tab=designs]";
const NAME = `${CANVAS} [data-canvas-name]`;
const SWITCHER = "[data-design-switcher]";
const [TRIPS, POSTER, PITCH] = [1, 2, 3];
const MINUTE = 60_000;

describe.skipIf(!enabled)("the Designs tab", () => {
  let app: DesignsApp;
  let kept: KeptDesigns;
  let now: number;
  beforeAll(async () => {
    app = await openDesignsApp();
    kept = await keptDesigns(app.dataDir, app.botId);
  }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);
  beforeEach(() => { now = Date.now(); });
  afterEach(async () => {
    kept.clear();
    await unreachable();
    expect(app.errors.splice(0)).toEqual([]);
  });

  const unreachable = (...urls: string[]) => app.request("Network.setBlockedURLs", { urls });
  const threeDesigns = () => {
    kept.keep({ number: PITCH, name: "Pitch for gyms", updatedAt: now - 90 * MINUTE });
    kept.keep({ number: TRIPS, name: "Weekend trips", updatedAt: now - 5 * MINUTE });
    kept.keep({ number: POSTER, name: "Opening night poster", updatedAt: now - 30 * MINUTE });
  };
  const openTab = async (look?: Look) => {
    await app.load(look);
    await app.click(PILL);
    await app.until(`document.querySelector("${TAB}")`, "the bot's panel");
    await app.settled();
    await app.click(TAB);
    await app.until(`document.querySelector("[data-designs]:not([data-designs=reading])")`, "the Designs");
    await app.settled();
  };
  const tile = (number: number) => `[data-design=${designId(number)}]`;
  const names = () => app.evaluate(`[...document.querySelectorAll("[data-design] > button > span:nth-child(2)")].map((one) => one.textContent)`);
  const text = (selector: string) => app.evaluate(`document.querySelector('${selector}')?.textContent ?? null`);
  const buttonSaying = async (words: string, within = "document") => {
    await app.evaluate(`(() => { document.querySelector("[data-pressed-next]")?.removeAttribute("data-pressed-next"); [...${within}.querySelectorAll("button")].find((one) => one.textContent.trim() === ${JSON.stringify(words)}).setAttribute("data-pressed-next", ""); })()`);
    await app.click("[data-pressed-next]");
  };
  const choose = async (number: number, action: "Rename" | "Delete") => {
    const { x, y } = await app.box(tile(number));
    await app.move(x + 20, y + 40);
    await app.click(`${tile(number)} [aria-haspopup=menu]`);
    await app.until(`document.querySelector("[role=menuitem]")`, "the menu");
    await app.settled();
    await buttonSaying(action, `document.querySelector("[role=menu]")`);
    await app.settled();
  };
  const onCanvas = async () => {
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
  };
  const closed = async () => {
    await app.until(`!document.querySelector("[data-canvas-column]")`, "the closed Canvas");
    await app.settled();
  };
  const drawn = (number: number, name: string, updatedAt: number, revision: number) =>
    app.frame({ kind: "design.changed", botId: app.botId, design: { ...kept.keep({ number, name, updatedAt }), revision } });

  it("shows the bot's Designs newest first and follows the bot while it is open", async () => {
    threeDesigns();
    await openTab();
    expect(await names()).toEqual(["Weekend trips", "Opening night poster", "Pitch for gyms"]);
    expect(await text(tile(TRIPS))).toContain("5 min ago");

    await drawn(PITCH, "Pitch for gyms", now, 4);
    await expect.poll(names).toEqual(["Pitch for gyms", "Weekend trips", "Opening night poster"]);
    await drawn(4, "Menu board", now + 1, 1);
    await expect.poll(names).toEqual(["Menu board", "Pitch for gyms", "Weekend trips", "Opening night poster"]);
    await app.frame({ kind: "design.deleted", botId: app.botId, designId: designId(TRIPS) });
    await expect.poll(names).toEqual(["Menu board", "Pitch for gyms", "Opening night poster"]);

    await drawn(PITCH, "An older name", now + 2, 2);
    await app.frame({ kind: "design.deleted", botId: "another-bot", designId: designId(PITCH) });
    await app.settled();
    expect(await names()).toEqual(["Menu board", "Pitch for gyms", "Opening night poster"]);
  }, 120_000);

  it("keeps what the bot does while the list is being read, and reads it again after lost events", async () => {
    threeDesigns();
    await app.load();
    await app.evaluate(`(() => { const real = window.fetch; window.fetch = async (...asked) => { const answer = await real(...asked); if (/\\/designs$/.test(String(asked[0]))) await new Promise((go) => { window.__answer = go; }); return answer; }; })()`);
    await app.click(PILL);
    await app.until(`document.querySelector("${TAB}")`, "the bot's panel");
    await app.settled();
    await app.click(TAB);
    await app.until("window.__answer", "the held answer");
    await drawn(4, "Menu board", now, 1);
    await app.frame({ kind: "design.deleted", botId: app.botId, designId: designId(POSTER) });
    await app.evaluate("window.__answer()");
    await expect.poll(names).toEqual(["Menu board", "Weekend trips", "Pitch for gyms"]);

    kept.clear();
    kept.keep({ number: POSTER, name: "Opening night poster", updatedAt: now });
    await app.evaluate("window.__answer = undefined");
    await app.frame({ kind: "hello", cursor: "later", resumed: false });
    await app.until("window.__answer", "the second reading");
    expect(await names()).toEqual(["Menu board", "Weekend trips", "Pitch for gyms"]);
    await app.evaluate("window.__answer()");
    await expect.poll(names).toEqual(["Opening night poster"]);
  }, 120_000);

  it("opens a Design on the Canvas and comes back to the same place", async () => {
    for (let number = 1; number <= 40; number++) kept.keep({ number, name: `Design ${number}`, updatedAt: now - number * MINUTE });
    await openTab();
    await app.evaluate(`document.querySelector('${tile(30)}').scrollIntoView({ block: "center" })`);
    await app.settled();
    const before = await app.box(tile(30));
    await app.click(`${tile(30)} > button`);
    await onCanvas();
    expect(await text(NAME)).toBe("Design 30");
    await app.press("Escape");
    await closed();
    expect(await app.box(tile(30))).toEqual(before);
  }, 120_000);

  it("shows the Canvas in a window where the panel lies over the chat", async () => {
    threeDesigns();
    await openTab({ width: 1000 });
    await app.click(`${tile(POSTER)} > button`);
    await onCanvas();
    expect(await app.evaluate(`document.elementFromPoint(900, 450).closest('${CANVAS}') !== null`)).toBe(true);
    expect(await text(NAME)).toBe("Opening night poster");
  }, 120_000);

  it("renames a Design in the tab and on the Canvas", async () => {
    threeDesigns();
    await openTab();
    await choose(PITCH, "Rename");
    await app.until(`document.activeElement?.value === "Pitch for gyms"`, "the field with the name");
    await app.type("  Pitch   for two ");
    await app.press("Enter");
    await expect.poll(names).toEqual(["Weekend trips", "Opening night poster", "Pitch for two"]);
    await app.until(`!document.querySelector("[role=dialog] form")`, "the closed form");
    const { designs } = await app.evaluate(`fetch("/api/bots/${app.botId}/designs").then((answer) => answer.json())`);
    expect(designs[2]).toMatchObject({ id: designId(PITCH), name: "Pitch for two" });

    await app.click(`${tile(PITCH)} > button`);
    await onCanvas();
    expect(await text(NAME)).toBe("Pitch for two");
    await app.evaluate(`fetch("/api/bots/${app.botId}/designs/${designId(PITCH)}", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Pitch for three" }) })`);
    await expect.poll(() => text(NAME)).toBe("Pitch for three");
  }, 120_000);

  it("keeps the name being typed when it can't be saved", async () => {
    threeDesigns();
    await openTab();
    await choose(TRIPS, "Rename");
    await unreachable(`*${designId(TRIPS)}`);
    await app.type("Trips for two");
    await app.press("Enter");
    await app.until(`document.querySelector("[role=dialog] [role=alert]")`, "what went wrong");
    expect(await app.evaluate(`document.querySelector("[role=dialog] input").value`)).toBe("Trips for two");
    await unreachable();
    await app.press("Enter");
    await expect.poll(names).toEqual(["Trips for two", "Opening night poster", "Pitch for gyms"]);
  }, 120_000);

  it("deletes a Design after asking; its card keeps the picture and says that it is gone", async () => {
    threeDesigns();
    await openTab();
    await app.change({ designId: designId(TRIPS) });
    const card = `[data-design-card=${designId(TRIPS)}]`;
    await app.until(`document.querySelector('${card} img')?.naturalWidth > 0`, "the card's picture");

    await choose(TRIPS, "Delete");
    expect(await text("[role=alertdialog]")).toContain("Weekend trips");
    await app.press("Escape");
    await app.until(`!document.querySelector("[role=alertdialog]")`, "the closed question");
    expect(await names()).toHaveLength(3);

    await choose(TRIPS, "Delete");
    await buttonSaying("Delete", `document.querySelector("[role=alertdialog]")`);
    await expect.poll(names).toEqual(["Opening night poster", "Pitch for gyms"]);
    await app.until(`!document.querySelector("[role=alertdialog]")`, "the closed question");
    expect(await app.evaluate(`document.querySelector('${card} img').naturalWidth > 0`)).toBe(true);
    await app.click(card);
    await app.until(`document.querySelector('${CANVAS}')?.textContent.includes("This design was deleted")`, "what became of the Design");
  }, 120_000);

  it("says how to get a first Design, and shows it when it comes", async () => {
    await openTab();
    expect(await text("[data-designs=empty]")).toContain("Ask Pepper");
    await drawn(TRIPS, "Weekend trips", now, 1);
    await expect.poll(names).toEqual(["Weekend trips"]);
    await app.until(`!document.querySelector("[data-designs=empty]")`, "the end of the empty tab");
  }, 120_000);

  it("offers to try again when the list can't be read", async () => {
    threeDesigns();
    await app.load();
    await unreachable("*/api/bots/*/designs");
    await app.click(PILL);
    await app.until(`document.querySelector("${TAB}")`, "the bot's panel");
    await app.settled();
    await app.click(TAB);
    await app.until(`document.querySelector("[data-designs=failed]")`, "what went wrong");
    await app.settled();
    await unreachable();
    await buttonSaying("Try again");
    await expect.poll(names).toHaveLength(3);
  }, 120_000);

  it("switches Designs from the name on the Canvas, whose menu takes the first Escape", async () => {
    threeDesigns();
    await openTab();
    await app.click(`${tile(TRIPS)} > button`);
    await onCanvas();
    await app.click(NAME);
    await app.until(`document.activeElement?.matches("${SWITCHER} [aria-checked=true]")`, "the open menu");
    expect(await text(`${SWITCHER} [aria-checked=true]`)).toContain("Weekend trips");
    await app.press("Escape");
    await app.until(`!document.querySelector("${SWITCHER}")`, "the closed menu");
    expect(await app.evaluate(`Boolean(document.querySelector('${CANVAS}'))`)).toBe(true);

    await app.click(NAME);
    await app.until(`document.activeElement?.matches("${SWITCHER} [aria-checked=true]")`, "the open menu");
    await app.press("ArrowDown");
    await app.press("Enter");
    await expect.poll(() => text(NAME)).toBe("Opening night poster");
    await onCanvas();
    await app.press("Escape");
    await closed();
  }, 120_000);

  it("has nothing to switch to while the bot has one Design", async () => {
    kept.keep({ number: TRIPS, name: "Weekend trips", updatedAt: now });
    await openTab();
    await app.click(`${tile(TRIPS)} > button`);
    await onCanvas();
    await app.click(NAME);
    await app.settled();
    expect(await app.evaluate(`document.querySelector("${SWITCHER}")`)).toBe(null);
    await drawn(POSTER, "Opening night poster", now, 1);
    await app.until(`document.querySelector('${NAME}:not(:disabled)')`, "another Design to switch to");
  }, 120_000);

  it("loads 200 pictures only as they come near, and moves nothing when they arrive", async () => {
    for (let number = 1; number <= 200; number++) kept.keep({ number, name: `Design ${number}`, updatedAt: now - number * MINUTE });
    await openTab();
    const loaded = () => app.evaluate(`[...document.querySelectorAll("[data-design] img")].filter((one) => one.complete && one.naturalWidth).length`);
    await expect.poll(loaded).toBeGreaterThan(5);
    await app.settled();
    expect(await loaded()).toBeLessThan(60);
    const places = () => app.evaluate(`[...document.querySelectorAll("[data-design]")].map((one) => [one.offsetLeft, one.offsetTop, one.offsetHeight].join())`);
    const before = await places();
    expect(before).toHaveLength(200);
    await app.evaluate(`document.querySelector('${tile(150)}').scrollIntoView()`);
    await app.until(`document.querySelector('${tile(150)} img').naturalWidth > 0`, "a picture further down");
    expect(await loaded()).toBeLessThan(120);
    expect(await places()).toEqual(before);
  }, 120_000);

  it.each([
    ["Pitch for the climbing gyms in the north of the city, with the new prices and the names of everyone who paid already, v3"],
    ["Aufzugswartungsgenehmigungsverfahrensuebersicht".repeat(2)],
  ])("fits a very long name into its place: %s", async (name) => {
    kept.keep({ number: TRIPS, name, updatedAt: now });
    kept.keep({ number: POSTER, name: "Poster", updatedAt: now - MINUTE });
    await openTab();
    const [long, short] = [await app.box(`${tile(TRIPS)} > button`), await app.box(`${tile(POSTER)} > button`)];
    expect([long.width, long.height, long.y]).toEqual([short.width, short.height, short.y]);
    expect(await app.evaluate(`(() => { const view = document.querySelector("[data-designs]").closest(".overflow-y-auto"); return view.scrollWidth - view.clientWidth; })()`)).toBe(0);
    await choose(TRIPS, "Delete");
    const question = await app.box("[role=alertdialog]");
    expect(await app.evaluate(`document.querySelector("[role=alertdialog]").scrollWidth`)).toBeLessThanOrEqual(question.width);
    await app.press("Escape");
    await app.until(`!document.querySelector("[role=alertdialog]")`, "the closed question");
    await app.click(`${tile(TRIPS)} > button`);
    await onCanvas();
    const [canvas, pill] = [await app.box(CANVAS), await app.box(NAME)];
    expect(pill.x + pill.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  }, 120_000);

  it("isn't in a room's panel", async () => {
    await app.load();
    const { group } = await app.evaluate(`(async () => {
      const { bots } = await (await fetch("/api/bots")).json();
      const memberIds = bots.slice(0, 2).map(({ id }) => id);
      return (await fetch("/api/groups", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Launch", memberIds, setup: { bulletin: "" } }) })).json();
    })()`);
    await app.until(`document.querySelector('[data-sidebar-group-row="${group.id}"]')`, "the room");
    await app.evaluate(`document.querySelector('[data-sidebar-group-row="${group.id}"]').click()`);
    await app.until(`document.querySelector("${PILL}")?.textContent.includes("Launch")`, "the room's chat");
    await app.click(PILL);
    await app.until(`document.querySelector("[data-panel-tab=details]")`, "the room's panel");
    expect(await app.evaluate(`[...document.querySelectorAll("[data-panel-tab]")].map((one) => one.dataset.panelTab)`)).toEqual(["details", "computer", "advanced"]);
  }, 120_000);
});
