import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { CHROME_PATH, openHeadlessChrome, type HeadlessPage } from "./headless-chrome.ts";
import { mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping submenu aim UI e2e: no Chrome at TAKO_CDP_CHROME");

(enabled ? it : it.skip)("keeps the Support submenu open on a diagonal path and closes it on a straight one", async () => {
  const profile = mkdtempSync(join(tmpdir(), "tako-submenu-chrome-"));
  let ui: MountedPreview | undefined;
  let page: HeadlessPage | undefined;
  try {
    ui = await mountPreview({ info: { url: "http://127.0.0.1:9" } }, { entry: "/scripts/testing/submenu-aim-preview.tsx", route: "/__submenu-aim.html", title: "Isolated submenu aim", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until } = page;
    await send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: ui.previewUrl });
    await until(`document.querySelector('button[aria-haspopup="menu"]')`);

    const accountMenu = '[role="menu"][aria-label$="ccount"]';
    const mouse = (x: number, y: number) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    const box = (selector: string) => evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`) as Promise<{ left: number; right: number; top: number; bottom: number; x: number; y: number }>;
    const subOpen = () => evaluate(`Boolean(document.querySelector('[data-submenu="support"]'))`) as Promise<boolean>;
    const row = (key: string) => `${accountMenu} [data-menu-key="${key}"]`;
    const walk = async (from: { x: number; y: number }, to: { x: number; y: number }, steps = 14, pause = 20) => {
      for (let step = 1; step <= steps; step++) {
        await mouse(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
        await delay(pause);
      }
    };
    const press = async (at: { x: number; y: number }) => {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", clickCount: 1 });
    };
    const reopen = async (menu: string, trigger: string, shown: string) => {
      await mouse(5, 5);
      await press({ x: 5, y: 5 });
      await until(`!document.querySelector(${JSON.stringify(menu)})`);
      await press(await box(trigger));
      await until(`document.querySelector(${JSON.stringify(shown)})`);
      await delay(300);
      return box(shown);
    };
    const enterSupport = async (trigger: string, side: "left" | "right") => {
      const support = await reopen(accountMenu, trigger, row("support"));
      const from = { x: side === "left" ? support.left + 30 : support.right - 30, y: support.y };
      await walk({ x: side === "left" ? support.left - 40 : support.right + 20, y: support.y }, from, 4);
      await until(`document.querySelector('[data-submenu="support"]')`);
      await delay(250);
      return { from };
    };
    const openSupport = () => enterSupport('button[aria-haspopup="menu"]', "left");

    let { from } = await openSupport();
    const sub = await box('[data-submenu="support"]');
    const target = await box(`[data-submenu="support"] [data-menu-key="export"]`);
    await walk(from, { x: sub.left + 20, y: target.y }, 24, 40);
    await delay(500);
    expect(await subOpen(), "a diagonal path across Settings keeps the submenu").toBe(true);
    const settings = await box(row("settings"));
    expect(target.y, "the path really passed the Settings row's height").toBeGreaterThan(settings.top);

    ({ from } = await openSupport());
    const menu = await box(accountMenu);
    const gapSub = await box('[data-submenu="support"]');
    const gapX = (menu.right + gapSub.left) / 2;
    await walk(from, { x: gapX, y: from.y }, 8);
    await delay(500);
    expect(await subOpen(), "resting in the gap keeps the submenu").toBe(true);
    await walk({ x: gapX, y: from.y }, { x: gapSub.left + 20, y: from.y }, 4);
    await delay(300);
    expect(await subOpen(), "and it is still there once inside").toBe(true);

    ({ from } = await openSupport());
    const signOut = await box(row("signout"));
    await walk(from, { x: from.x, y: signOut.y }, 10);
    await delay(500);
    expect(await subOpen(), "a straight path down closes it").toBe(false);

    const openRightSupport = () => enterSupport('[data-right-popover] button[aria-haspopup="menu"]', "right");
    const rightStart = (await openRightSupport()).from;
    const rightMenu = await box(accountMenu);
    const leftSub = await box('[data-submenu="support"]');
    expect(leftSub.right, "submenu flipped to the left side of the right-edge menu").toBeLessThan(rightMenu.left);
    const about = await box(`[data-submenu="support"] [data-menu-key="about"]`);
    await walk(rightStart, { x: leftSub.right - 25, y: about.y }, 18, 25);
    await delay(400);
    expect(await subOpen(), "diagonal glide down-left across Settings keeps flipped submenu open").toBe(true);
    const rightStart2 = (await openRightSupport()).from;
    const leftGapX = (leftSub.right + rightMenu.left) / 2;
    await walk(rightStart2, { x: leftGapX, y: rightStart2.y }, 8, 20);
    await delay(500);
    expect(await subOpen(), "resting in the left-side gap keeps flipped submenu open").toBe(true);
    const rightStart3 = (await openRightSupport()).from;
    const helpCenter = await box(`[data-submenu="support"] [data-menu-key="help"]`);
    await walk(rightStart3, { x: leftSub.right - 25, y: helpCenter.y }, 14, 25);
    await delay(300);
    expect(await subOpen(), "diagonal glide up-left keeps clamped submenu open").toBe(true);

    const botMenu = () => `[role="menu"][aria-label="Actions for Scout"]`;
    const moveOpen = () => evaluate(`Boolean(document.querySelector('[data-submenu="move"]'))`) as Promise<boolean>;
    const botRowBox = (label: string) => evaluate(`(() => {
      const b = [...document.querySelectorAll('[role^="menuitem"]')].find((node) => node.textContent?.includes(${JSON.stringify(label)})).getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, x: b.left + b.width / 2, y: b.top + b.height / 2 };
    })()`) as Promise<{ left: number; right: number; top: number; bottom: number; x: number; y: number }>;
    const openMove = async (byClick = false) => {
      const move = await reopen(botMenu(), "[data-open-bot-menu]", '[data-menu-key="move"]');
      const start = { x: move.left + 40, y: move.y };
      if (byClick) {
        await mouse(start.x, start.y);
        await press(start);
      } else {
        await walk({ x: move.left - 30, y: move.y }, start, 4);
      }
      await until(`document.querySelector('[data-submenu="move"]')`);
      await delay(150);
      return { move, from: start };
    };

    let botFrom = (await openMove(false)).from;
    const flyoutBox = await box('[data-submenu="move"]');
    const createSection = await botRowBox("Create section");
    const markUnread = await botRowBox("Mark as unread");
    const renameBot = await botRowBox("Rename bot");
    expect(createSection.y, "path crosses Mark as unread's height").toBeGreaterThan(markUnread.top);
    const midPoint = { x: (botFrom.x + flyoutBox.left) / 2, y: (botFrom.y + createSection.y) / 2 };
    await walk(botFrom, midPoint, 10, 20);
    const lit = () => evaluate(`[...document.querySelectorAll('[data-highlighted]')].map((node) => node.dataset.menuKey).join()`);
    expect(await lit(), "no row on the way lights up while crossing").toBe("move");
    await walk(midPoint, { x: flyoutBox.left + 30, y: createSection.y }, 10, 20);
    await delay(400);
    expect(await moveOpen(), "diagonal path across Mark as unread and Rename bot keeps Move to open").toBe(true);
    expect(await lit(), "the row under the mouse lights up once inside the submenu").toContain("new-section");

    await walk({ x: flyoutBox.left + 30, y: createSection.y }, { x: renameBot.x, y: renameBot.y }, 8, 20);
    await delay(100);
    expect(await moveOpen(), "returning from submenu onto sibling row closes it").toBe(false);

    botFrom = (await openMove(true)).from;
    await walk(botFrom, { x: flyoutBox.left + 30, y: createSection.y }, 18, 25);
    await delay(400);
    expect(await moveOpen(), "click-opened Move to stays open on diagonal path").toBe(true);

    botFrom = (await openMove(false)).from;
    const botSheet = await box(botMenu());
    const moveGapX = (botSheet.right + flyoutBox.left) / 2;
    await walk(botFrom, { x: moveGapX, y: botFrom.y }, 8, 20);
    await delay(500);
    expect(await moveOpen(), "resting in the 4px gap keeps Move to open").toBe(true);
    await walk({ x: moveGapX, y: botFrom.y }, { x: flyoutBox.left + 25, y: botFrom.y }, 4, 20);
    await delay(300);
    expect(await moveOpen(), "entering Grok Bot after the gap keeps it open").toBe(true);

    const { move: moveBox } = await openMove(false);
    const pin = await botRowBox("Pin");
    const grokBot = await botRowBox("Grok Bot");
    await mouse(moveBox.left + 50, moveBox.top + 3);
    await walk({ x: moveBox.left + 50, y: moveBox.top + 3 }, { x: moveBox.right - 20, y: pin.bottom - 2 }, 6, 20);
    await walk({ x: moveBox.right - 20, y: pin.bottom - 2 }, { x: flyoutBox.left + 30, y: grokBot.y }, 6, 20);
    await delay(300);
    expect(await moveOpen(), "grazing Pin on the way right into Grok Bot keeps Move to open").toBe(true);

    botFrom = (await openMove(false)).from;
    const aimClick = { x: botFrom.x + 30, y: markUnread.y };
    await walk(botFrom, aimClick, 6, 15);
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: aimClick.x, y: aimClick.y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: aimClick.x, y: aimClick.y, button: "left", clickCount: 1 });
    await until(`!document.querySelector(${JSON.stringify(botMenu())})`);

    botFrom = (await openMove(false)).from;
    await walk(botFrom, { x: botFrom.x, y: renameBot.y }, 10, 20);
    await delay(200);
    expect(await moveOpen(), "straight down onto sibling rows closes Move to").toBe(false);

    await evaluate(`document.addEventListener("pointermove", (event) => { window.lastMoveAt = event.timeStamp; }, true)`);
    const moveOpenAfterResting = (ms: number) => evaluate(`new Promise((resolve) => setTimeout(() => resolve(Boolean(document.querySelector('[data-submenu="move"]'))), window.lastMoveAt + ${ms} - performance.now()))`) as Promise<boolean>;
    for (const pause of [60, 280]) {
      botFrom = (await openMove(false)).from;
      const halfway = { x: (botFrom.x + flyoutBox.left) / 2, y: (botFrom.y + createSection.y) / 2 };
      await walk(botFrom, halfway, 8, 15);
      expect(await moveOpenAfterResting(pause), `a rest of ${pause} ms on the way keeps Move to open`).toBe(true);
      await walk(halfway, { x: flyoutBox.left + 30, y: createSection.y }, 8, 15);
      await delay(300);
      expect(await moveOpen(), `and it is still open on arrival after ${pause} ms`).toBe(true);
    }

    botFrom = (await openMove(false)).from;
    const stopped = { x: (botFrom.x + flyoutBox.left) / 2, y: (botFrom.y + createSection.y) / 2 };
    await walk(botFrom, stopped, 8, 15);
    await until(`!document.querySelector('[data-submenu="move"]')`);
    expect(await lit(), "a mouse that stays there gets the row under it").not.toBe("move");
  } finally {
    page?.close();
    await ui?.close();
    await delay(300);
    rmSync(profile, { recursive: true, force: true });
  }
}, 120_000);
