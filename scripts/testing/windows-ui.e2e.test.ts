import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "./headless-chrome.ts";
import { mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping windows UI e2e: no Chrome at TAKO_CDP_CHROME");

const PLACE = '[role="dialog"]:not([data-closed])';
const QUESTION = '[role="alertdialog"]:not([data-closed])';
const SECOND = "[data-new-place]:not([data-closed])";
const LIST = '[role="combobox"][aria-expanded="true"]';
const ARRIVED = 400;
const CTRL = 2;

(enabled ? describe : describe.skip)("a window in a real browser", () => {
  const profile = mkdtempSync(join(tmpdir(), "tako-windows-chrome-"));
  let ui: MountedPreview;
  let page: HeadlessPage;

  beforeAll(async () => {
    ui = await mountPreview({ info: { url: "http://127.0.0.1:9" } }, { entry: "/scripts/testing/windows-preview.tsx", route: "/__windows.html", title: "Isolated windows", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
  }, 120_000);

  afterAll(async () => {
    await page?.close();
    await ui?.close();
    rmSync(profile, { recursive: true, force: true });
  });

  const pressAt = async (x: number, y: number) => {
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const click = async (selector: string) => {
    const at = await page.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`) as { x: number; y: number };
    await pressAt(at.x, at.y);
  };
  const key = async (name: string, modifiers = 0) => {
    const text = name === "Enter" ? "\r" : name.length === 1 ? name : undefined;
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9 }[name], text, modifiers });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, modifiers });
  };
  const focused = () => page.evaluate(`document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent`);
  const pressed = () => page.evaluate("window.pressed");
  const gone = (selector: string) => page.until(`!document.querySelector(${JSON.stringify(selector)})`, 5_000);
  const there = (selector: string) => page.until(`document.querySelector(${JSON.stringify(selector)})`, 5_000);

  const isSeen = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})].some((one) => one.checkVisibility())`;
  const heard = async () => (await page.send("Accessibility.getFullAXTree") as { nodes: { nodeId: string; parentId?: string; ignored: boolean; role?: { value: string }; name?: { value: string } }[] }).nodes;
  const canHear = async (name: string) => (await heard()).some((node) => !node.ignored && node.name?.value === name);
  const heardInside = async (role: string, name: string) => {
    const nodes = await heard();
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    const windows: (string | undefined)[] = [];
    let node = nodes.find((one) => one.role?.value === role && one.name?.value === name);
    while ((node = node?.parentId ? byId.get(node.parentId) : undefined)) if (node.role?.value === "dialog") windows.push(node.name?.value);
    return windows;
  };
  const expectInside = async (sheet: string, title: string) => {
    for (const [opener, shown, role, name] of [
      ['[role="combobox"]', '[role="option"]', "option", "America"],
      ["[data-menu]", '[role="menuitem"]', "menuitem", "Copy name"],
      ["[data-help]", '[aria-label="About regions"]', "dialog", "About regions"],
    ] as const) {
      await click(`${sheet} ${opener}`);
      await page.until(isSeen(shown), 5_000);
      await delay(ARRIVED);
      expect(await heardInside(role, name), name).toContain(title);
      await key("Escape");
      await page.until(`!(${isSeen(shown)})`, 5_000);
    }
  };

  beforeEach(async () => {
    await page.send("Page.navigate", { url: ui.previewUrl });
    await page.until(`document.querySelector("[data-open]")`, 20_000);
    await click("[data-open]");
    await there(PLACE);
    await delay(ARRIVED);
  });

  it("starts in its field, keeps Tab inside, and gives the keyboard back on Escape", async () => {
    expect(await focused()).toBe("Name");
    const visited = new Set<unknown>();
    for (let step = 0; step < 12; step++) {
      await key("Tab");
      expect(await page.evaluate(`document.querySelector(${JSON.stringify(PLACE)}).contains(document.activeElement)`)).toBe(true);
      visited.add(await focused());
    }
    expect(visited.size).toBeGreaterThan(5);
    await page.evaluate(`document.querySelector("[data-under]").focus()`);
    expect(await focused(), "the page behind takes no focus").not.toBe("Under");
    await key("Escape");
    await gone(PLACE);
    expect(await focused()).toBe("Edit");
  });

  it("lets Escape close one thing at a time: the open list, then the window", async () => {
    await click(`${PLACE} [role="combobox"]`);
    await there(LIST);
    await key("Escape");
    await gone(LIST);
    await there(PLACE);
    await key("Escape");
    await gone(PLACE);
  });

  it("puts a question over it that starts on Cancel, and comes back to the button that asked", async () => {
    await click("[data-delete]");
    await there(QUESTION);
    await delay(ARRIVED);
    expect(await focused()).toBe("Cancel");
    await key("Escape");
    await gone(QUESTION);
    await there(PLACE);
    expect(await focused()).toBe("Delete");
    await click("[data-delete]");
    await there(QUESTION);
    await delay(ARRIVED);
    await key("Tab");
    await key("Enter");
    await gone(QUESTION);
    expect((await pressed() as string[]).filter((name) => name === "delete")).toEqual(["delete"]);
  });

  it("shows a list, a menu and a popover to a screen reader inside the window they opened from", () => expectInside(PLACE, "Edit place"));

  it("keeps the page behind from a screen reader until it is closed, and lets a message on top be read", async () => {
    await click("[data-say]");
    await page.until(`document.body.textContent.includes("Link copied")`, 5_000);
    await delay(ARRIVED);
    expect([await canHear("Under"), await canHear("Copy link"), await canHear("Link copied")]).toEqual([false, true, true]);
    await click("[data-delete]");
    await there(QUESTION);
    await delay(ARRIVED);
    await key("Escape");
    await gone(QUESTION);
    expect(await canHear("Under"), "a window is still open").toBe(false);
    await key("Escape");
    await gone(PLACE);
    expect(await canHear("Under")).toBe(true);
  });

  it("can be typed in when a shortcut opened it over another window", async () => {
    await key("n", CTRL);
    await there(SECOND);
    await delay(ARRIVED);
    expect(await focused()).toBe("New name");
    await key("a");
    expect(await page.evaluate("document.activeElement.value")).toBe("a");
    await key("Escape");
    await gone(SECOND);
    await there(PLACE);
    expect(await focused()).toBe("Name");
  });

  it("closes on a press beside it, which presses nothing under it", async () => {
    await click("[data-under]");
    await gone(PLACE);
    expect(await pressed()).toEqual(["open"]);
    await delay(ARRIVED);
    await click("[data-under]");
    expect(await pressed()).toEqual(["open", "under"]);
  });

  it("leaves the desktop app's own window buttons on top of it, pressable without closing it", async () => {
    await click("[data-window-buttons] button:last-child");
    expect(await pressed()).toEqual(["open", "close app"]);
    await there(PLACE);
    await click("[data-delete]");
    await there(QUESTION);
    await delay(ARRIVED);
    await click("[data-window-buttons] button:first-child");
    expect(await pressed()).toEqual(["open", "close app", "minimize app"]);
    await there(QUESTION);
  });

  it("leaves a message on top of it that can be pressed without closing it", async () => {
    await click("[data-say]");
    await page.until(`[...document.querySelectorAll("button")].some((button) => button.textContent === "Open")`);
    await delay(ARRIVED);
    await page.evaluate(`[...document.querySelectorAll("button")].find((button) => button.textContent === "Open").setAttribute("data-toast-open", "")`);
    await click("[data-toast-open]");
    expect(await pressed()).toEqual(["open", "toast"]);
    await there(PLACE);
  });

  describe("on a phone", () => {
    const WIDTH = 390, HEIGHT = 844;
    const touch = (type: string, y: number) => page.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: WIDTH / 2, y }] });
    const place = (selector: string) => page.evaluate(`(() => { const { left, top, width, bottom } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left, top, width, bottom }; })()`) as Promise<{ left: number; top: number; width: number; bottom: number }>;
    const risen = (selector: string) => page.until(`Math.abs((document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().bottom ?? 0) - ${HEIGHT}) < 1`, 5_000);
    const dragDown = async (selector: string, share: number) => {
      const { top, bottom } = await place(selector);
      const from = top + 14, steps = 12;
      await touch("touchStart", from);
      for (let step = 1; step <= steps; step++) {
        await touch("touchMove", from + ((bottom - top) * share * step) / steps);
        await delay(14);
      }
      await delay(150);
      await touch("touchEnd", 0);
    };

    beforeAll(async () => {
      await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      await page.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: true });
    });

    beforeEach(() => risen(PLACE));

    it("stands on the bottom edge, as wide as the screen, and leaves on a drag down", async () => {
      expect(await place(PLACE)).toMatchObject({ left: 0, width: WIDTH, bottom: HEIGHT });
      await dragDown(PLACE, 0.9);
      await gone(PLACE);
      expect(await focused()).toBe("Edit");
    });

    it("keeps what opens in the phone's own sheet inside it, and a drag on the list leaves the sheet where it is", async () => {
      const SHEET = '[role="dialog"][aria-label="Regions"]';
      await key("Escape");
      await gone('[role="dialog"]');
      await click("[data-open-sheet]");
      await there(SHEET);
      await risen(SHEET);
      await expectInside(SHEET, "Regions");
      const { top } = await place(SHEET);
      await click(`${SHEET} [role="combobox"]`);
      await there(LIST);
      await delay(ARRIVED);
      const from = (await place('[role="option"]')).top + 10;
      await touch("touchStart", from);
      for (const by of [10, 30, 60, 90]) await touch("touchMove", from + by);
      expect((await place(SHEET)).top).toBeCloseTo(top, 0);
      await touch("touchEnd", 0);
    });

    it("closes only the question on Escape when it was asked in the phone's own sheet", async () => {
      const SHEET = '[role="dialog"][aria-label="Regions"]';
      await key("Escape");
      await gone('[role="dialog"]');
      await click("[data-open-sheet]");
      await there(SHEET);
      await risen(SHEET);
      await click(`${SHEET} [data-delete]`);
      await there(QUESTION);
      await key("Escape");
      await gone('[role="alertdialog"]');
      expect((await place(SHEET)).bottom).toBe(HEIGHT);
      await delay(ARRIVED);
      await there(SHEET);
    });

    it("springs back from a short drag", async () => {
      const { top } = await place(PLACE);
      await dragDown(PLACE, 0.2);
      await risen(PLACE);
      expect((await place(PLACE)).top).toBeCloseTo(top, 0);
    });

    it("takes a drag down on a question as Cancel", async () => {
      await click("[data-delete]");
      await there(QUESTION);
      await risen(QUESTION);
      expect(await focused()).toBe("Cancel");
      await dragDown(QUESTION, 0.9);
      await gone(QUESTION);
      await there(PLACE);
      expect(await pressed()).toEqual(["open"]);
    });

    it("opens a list over itself that can be picked from", async () => {
      await click(`${PLACE} [role="combobox"]`);
      await there(LIST);
      await delay(ARRIVED);
      await page.evaluate(`[...document.querySelectorAll("[role=option]")].find((option) => option.textContent.includes("America")).setAttribute("data-america", "")`);
      await click("[data-america]");
      await gone(LIST);
      expect(await page.evaluate(`document.querySelector(${JSON.stringify(`${PLACE} [role="combobox"]`)}).textContent`)).toBe("America");
    });

    it("leaves a message on top of it that can be pressed without closing it", async () => {
      await click("[data-say]");
      await page.until(`[...document.querySelectorAll("button")].some((button) => button.textContent === "Open")`);
      await delay(ARRIVED);
      await page.evaluate(`[...document.querySelectorAll("button")].find((button) => button.textContent === "Open").setAttribute("data-toast-open", "")`);
      await click("[data-toast-open]");
      expect(await pressed()).toEqual(["open", "toast"]);
      await there(PLACE);
    });
  });
});
