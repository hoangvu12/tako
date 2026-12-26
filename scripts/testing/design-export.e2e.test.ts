import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { DesignStore, summaryOf } from "../../apps/server/designs/store.ts";
import type { Design } from "../../packages/shared/design/design.ts";
import { DESIGN_ID, tripsDesign } from "./chat-gallery/design-samples.ts";
import { startJob } from "./design-job-player.ts";
import { ferryJob } from "./design-jobs.ts";
import { CANVAS, CARD, openDesignsApp, type DesignsApp } from "./designs-app.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the Canvas's exports: set TAKO_UI_E2E=1 to run them in an isolated browser");

const BUTTON = `${CANVAS} [data-canvas-export]`;
const MENU = "[data-canvas-export-menu]";
const ACTION = `${MENU} [data-canvas-export-action]`;
const MANY = 80;

function withScreens(design: Design, count: number): Design {
  const screens = Array.from({ length: count }, (_, nth) => ({ ...design.nodes.trip!, id: `trip${nth}`, name: `Trip ${nth + 1}`, left: nth * 470 }));
  return { ...design, screens: screens.map(({ id }) => id), nodes: { ...design.nodes, ...Object.fromEntries(screens.map((screen) => [screen.id, screen])) } };
}

const withAScreenThisWide = (width: number) => (design: Design): Design =>
  ({ ...design, screens: ["today"], nodes: { ...design.nodes, today: { ...design.nodes.today!, width } } });

const onAConicGradient = (design: Design): Design =>
  ({ ...design, screens: ["today"], nodes: { ...design.nodes, today: { ...design.nodes.today!, background: "conic-gradient(#f7f5f0, #f3a712, #f7f5f0)" } } });

describe.skipIf(!enabled)("exporting from the Canvas", () => {
  let app: DesignsApp;
  let downloads: string;
  beforeAll(async () => {
    app = await openDesignsApp();
    downloads = mkdtempSync(join(tmpdir(), "design-downloads-"));
    await app.request("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    rmSync(downloads, { recursive: true, force: true });
  }, 60_000);
  afterEach(() => { expect(app.errors.splice(0)).toEqual([]); });

  const saveDesign = (change: (design: Design) => Design) => {
    app.design = change(tripsDesign(app.botId));
    new DesignStore(join(app.dataDir, "designs")).save(app.botId, Buffer.from(JSON.stringify(app.design)), summaryOf(app.design));
  };
  const openMenuOf = async (change: (design: Design) => Design) => {
    await app.load();
    saveDesign(change);
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
    await openMenu();
  };
  const openMenu = async () => {
    await app.click(BUTTON);
    await app.until(`document.querySelector('${MENU}')`, "the export menu");
    await app.settled();
  };
  const press = async (within: string, words: string) => {
    await app.evaluate(`(() => { document.querySelector("[data-pressed-next]")?.removeAttribute("data-pressed-next"); [...document.querySelectorAll('${within}')].find((one) => one.textContent.trim() === ${JSON.stringify(words)}).setAttribute("data-pressed-next", ""); })()`);
    await app.click("[data-pressed-next]");
    await app.settled();
  };
  const choose = async (row: string, option: string) => {
    await app.click(`${MENU} [role=combobox][aria-label="${row}"]`);
    await app.until(`document.querySelector("[role=option]")`, row);
    await app.settled();
    await press("[role=option]", option);
  };
  const says = (words: string) => app.until(`document.querySelector('${MENU}')?.innerText.includes(${JSON.stringify(words)})`, words);
  const progress = async () => Number(/Exporting (\d+) of/.exec(await app.evaluate(`document.querySelector('${MENU}').innerText`))?.[1]);
  const isOpen = (selector: string) => app.evaluate(`Boolean(document.querySelector('${selector}:not([aria-hidden=true])'))`) as Promise<boolean>;

  it("saves the chosen Screen in the chosen format and size, and Escape closes only the menu", async () => {
    await openMenuOf((design) => design);
    await choose("Screens", "Trip");
    await press(`${MENU} [role=radio]`, "2×");
    await app.click(ACTION);
    await says("Exported");
    await expect.poll(() => readdirSync(downloads)).toEqual(["trip@2x.png"]);
    const picture = readFileSync(join(downloads, "trip@2x.png"));
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([780, 1688]);

    await app.press("Escape");
    await app.settled();
    expect([await isOpen(MENU), await isOpen(CANVAS)]).toEqual([false, true]);
    expect(await app.evaluate(`document.activeElement.matches('${BUTTON}')`)).toBe(true);
  }, 120_000);

  it("counts the Screens of a long export, goes on while the menu is closed and stops on Cancel", async () => {
    await openMenuOf((design) => withScreens(design, MANY));
    const before = await app.box(ACTION);
    await press(`${MENU} [role=radio]`, "3×");
    await app.click(ACTION);
    await expect.poll(progress, { timeout: 60_000 }).toBeGreaterThan(0);
    await app.settled();
    const during = await app.box(ACTION);
    expect([during.y, during.x + during.width]).toEqual([before.y, before.x + before.width]);

    const seen = await progress();
    await app.press("Escape");
    await app.settled();
    await openMenu();
    await expect.poll(progress, { timeout: 60_000 }).toBeGreaterThan(seen);
    await press(`${MENU} button`, "Cancel");
    expect(await app.evaluate(`document.querySelector('${ACTION}').innerText`)).toBe("Export");
    expect(existsSync(join(downloads, "Weekend trips.zip"))).toBe(false);
  }, 180_000);

  it("says in the menu what in an SVG is a picture", async () => {
    await openMenuOf(onAConicGradient);
    await choose("Format", "SVG");
    await app.click(ACTION);
    await says("Conic gradients are pictures inside today.svg, not shapes.");
    await expect.poll(() => readdirSync(downloads)).toContain("today.svg");
  });

  it("says in the menu why an export failed, and can try again with another choice", async () => {
    await openMenuOf(withAScreenThisWide(17_000));
    await choose("Format", "WebP");
    await app.click(ACTION);
    await says("too large for one picture: 17000 x");
    await app.settled();
    saveDesign(withAScreenThisWide(18_000));
    await press(`${MENU} button`, "Try again");
    await says("too large for one picture: 18000 x");
    await choose("Format", "JPEG");
    await press(`${MENU} button`, "Export");
    await says("Exported");
    await expect.poll(() => readdirSync(downloads)).toContain("today.jpg");
  }, 120_000);

  it("keeps up with a bot at work, and leaves when the Design is deleted", async () => {
    await app.load({ talk: "asked" });
    const job = startJob(app, ferryJob(DESIGN_ID, app.botId), "job");
    await job.next();
    await app.until(`document.querySelector('${CARD}')`, "the card");
    await app.settled();
    await app.click(CARD);
    await app.until(`document.querySelector('${CANVAS} [data-canvas-screen]')`, "the Design on the Canvas");
    await app.settled();
    await openMenu();
    await job.playAll(5);
    await app.until(`document.querySelector('${MENU} [role=combobox]').innerText.trim() === "All ${app.design!.screens.length}"`, "every Screen in the menu");
    await app.frame({ kind: "design.deleted", botId: app.botId, designId: DESIGN_ID });
    await app.settled();
    expect(await isOpen(MENU)).toBe(false);
    expect(await app.evaluate(`document.querySelector('${BUTTON}').checkVisibility({ opacityProperty: true })`)).toBe(false);
  }, 120_000);
});
