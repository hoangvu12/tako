import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { CARD, openDesignsApp, type DesignsApp, type Frame } from "./designs-app.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the columns' glide: set TAKO_UI_E2E=1 to run it in an isolated browser");

const PILL = "main [data-chathead-pill]";
const SIDEBAR_BUTTON = "[data-sidebar-toggle]";
const ICONS_ONLY = 80;

describe.skipIf(!enabled)("the window's columns", () => {
  let app: DesignsApp;
  beforeAll(async () => { app = await openDesignsApp(); }, 180_000);
  afterAll(async () => { await app?.close(); }, 60_000);

  const openDesign = () => app.evaluate(`document.querySelector('${CARD}').click()`);
  const closeDesign = () => app.evaluate(`document.querySelector('${PILL}').click()`);
  const marks = async () => {
    await app.settled();
    return (await app.evaluate("window.__recordFrames(0)") as Frame[])[0]!.marks;
  };

  it.each(["comfortable", "avatars"] as const)("make room for a Design and come back to where they were, with the sidebar %s", async (sidebar) => {
    await app.load({ sidebar });
    await app.move(700, 400);
    const before = await marks();
    await openDesign();
    const beside = await marks();
    expect(beside.chat!.x).toBe(ICONS_ONLY);
    expect(beside.canvas!.x).toBeLessThan(1440);
    expect(before.canvas).toBeUndefined();
    await closeDesign();
    expect(await marks()).toEqual(before);
  }, 180_000);

  it("follow the sidebar when the person turns it with the keyboard", async () => {
    await app.load();
    await app.move(700, 400);
    const before = await marks();
    await app.press("\\", "Backslash", true);
    expect((await marks()).chat!.x).toBe(ICONS_ONLY);
    await app.press("\\", "Backslash", true);
    expect(await marks()).toEqual(before);
  }, 180_000);

  it("follow the sidebar's own button, which stays under the pointer and keeps the keyboard's place", async () => {
    await app.load();
    const place = await app.box(SIDEBAR_BUTTON);
    await app.click(SIDEBAR_BUTTON);
    expect((await marks()).chat!.x).toBe(ICONS_ONLY);
    expect(await app.box(SIDEBAR_BUTTON)).toEqual(place);
    expect(await app.evaluate(`document.activeElement === document.querySelector("${SIDEBAR_BUTTON}")`)).toBe(true);
    await app.click(SIDEBAR_BUTTON);
    expect((await marks()).chat!.x).toBeGreaterThan(ICONS_ONLY);
    expect(await app.box(SIDEBAR_BUTTON)).toEqual(place);
  }, 180_000);

  it("end where they began when turned around on the way, as often as asked", async () => {
    await app.load();
    await app.move(700, 400);
    const before = await marks();
    await app.slowTo(0.1);
    for (const turn of [openDesign, closeDesign, openDesign, closeDesign]) await turn();
    await app.slowTo(1);
    expect(await marks()).toEqual(before);
    expect(await app.evaluate(`Boolean(document.querySelector("[data-side-column]"))`)).toBe(false);
  }, 180_000);
});
