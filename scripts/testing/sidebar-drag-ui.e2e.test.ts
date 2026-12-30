import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { CHROME_PATH } from "./headless-chrome.ts";
import { openSidebarOfFive, sidebarDrag } from "./sidebar-drag.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping sidebar drag UI e2e: no Chrome at TAKO_CDP_CHROME");
const strip = process.env.TAKO_SIDEBAR_DRAG_STRIP;

(enabled ? it : it.skip)("reorders bots by dragging, Discord's way", async () => {
  const profile = mkdtempSync(join(tmpdir(), "tako-drag-chrome-"));
  let opened: Awaited<ReturnType<typeof openSidebarOfFive>> | undefined;
  try {
    opened = await openSidebarOfFive({ ports: "19700-19790", profile, order: "custom" });
    const { wire, ids, page } = opened, { send, evaluate, until } = page;
    const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name]));
    const saved = async () => (await wire()).filter((bot) => names[bot.id]).map((bot) => `${names[bot.id]}${bot.section ? `@${bot.section}` : ""}`);
    const savedLists = async () => { const all = await saved(); return [all.filter((name) => !name.includes("@")), all.filter((name) => name.endsWith("@Work"))]; };
    expect(await saved()).toEqual(["Atlas", "Bea", "Cleo", "Dodo@Work", "Echo@Work"]);

    const { centre, mouse, lifted, photograph, dragAndHold } = sidebarDrag(page, ids);
    const shown = async () => await evaluate(`[...document.querySelectorAll('[data-sidebar-bot-row]')].map((row) => row.dataset.sidebarBotRow)`) as string[];
    const shownNames = async () => (await shown()).map((id) => names[id]).filter(Boolean);
    const moved = () => evaluate(`[...document.querySelectorAll('[data-bot-reorder-row], [data-sidebar-section-id]')].filter((node) => node.style.transform).length`) as Promise<number>;
    const frames: Buffer[] = [];
    const frame = async () => {
      if (!strip) return;
      frames.push(await photograph());
    };

    await frame();
    const bea = await centre("Bea");
    await mouse("mousePressed", bea.x, bea.y);
    await mouse("mouseMoved", bea.x, bea.y + 2);
    expect(await lifted(), "two pixels is still a click").toBe(false);
    await mouse("mouseReleased", bea.x, bea.y + 2);
    await until(`document.querySelector('[data-sidebar-bot-row="${ids.Bea}"]').getAttribute('aria-current') === 'page'`, 10_000);
    expect(await saved()).toEqual(["Atlas", "Bea", "Cleo", "Dodo@Work", "Echo@Work"]);

    const atlas = await centre("Atlas"), cleo = await centre("Cleo");
    await mouse("mousePressed", atlas.x, atlas.y);
    await mouse("mouseMoved", atlas.x, atlas.y + 6);
    await delay(120);
    expect(await lifted(), "six pixels lifts the row").toBe(true);
    await frame();
    for (let step = 1; step <= 10; step++) { await mouse("mouseMoved", atlas.x, atlas.y + 6 + ((cleo.y + 14 - atlas.y - 6) * step) / 10); await delay(24); }
    await delay(260);
    expect(await moved(), "the rows Atlas passed made room").toBeGreaterThanOrEqual(2);
    expect(await evaluate(`document.querySelector('[data-bot-drop-line]').style.opacity`)).toBe("1");
    await frame();
    await mouse("mouseReleased", atlas.x, cleo.y + 14);
    await expect.poll(lifted).toBe(false);
    await expect.poll(moved, { message: "every slide is undone once the rows are in their new order" }).toBe(0);
    await frame();
    expect(await shownNames()).toEqual(["Dodo", "Echo", "Bea", "Cleo", "Atlas"]);
    await expect.poll(savedLists, { timeout: 5_000 }).toEqual([["Bea", "Cleo", "Atlas"], ["Dodo@Work", "Echo@Work"]]);
    expect(await evaluate(`document.querySelector('[data-sidebar-bot-row="${ids.Bea}"]').getAttribute('aria-current')`), "the drop opened no chat").toBe("page");

    const dodo = await centre("Dodo");
    await dragAndHold(await centre("Cleo"), dodo);
    expect(await moved()).toBeGreaterThan(0);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await delay(420);
    await mouse("mouseReleased", dodo.x, dodo.y);
    await delay(100);
    expect(await lifted()).toBe(false);
    expect(await moved()).toBe(0);
    expect(await shownNames()).toEqual(["Dodo", "Echo", "Bea", "Cleo", "Atlas"]);
    expect(await savedLists()).toEqual([["Bea", "Cleo", "Atlas"], ["Dodo@Work", "Echo@Work"]]);

    const echo = await centre("Echo");
    await dragAndHold(await centre("Cleo"), { x: echo.x, y: echo.y - 14 });
    await frame();
    await mouse("mouseReleased", echo.x, echo.y - 14);
    await delay(420);
    await frame();
    await expect.poll(shownNames, { timeout: 5_000 }).toEqual(["Dodo", "Cleo", "Echo", "Bea", "Atlas"]);
    await expect.poll(savedLists, { timeout: 5_000 }).toEqual([["Bea", "Atlas"], ["Dodo@Work", "Cleo@Work", "Echo@Work"]]);

    await evaluate(`document.querySelector('[data-sidebar-bot-row="${ids.Bea}"]').focus()`);
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
    await expect.poll(shownNames, { timeout: 5_000 }).toEqual(["Dodo", "Cleo", "Echo", "Atlas", "Bea"]);

    if (strip && frames.length) {
      await send("Page.navigate", { url: "about:blank" });
      await delay(200);
      await evaluate(`(() => {
        document.body.style.cssText = "margin:0;display:flex;gap:16px;padding:16px;background:#e9e9ec;width:max-content";
        for (const data of ${JSON.stringify(frames.map((png) => png.toString("base64")))}) {
          const img = new Image(); img.src = "data:image/png;base64," + data; img.style.cssText = "width:" + (img.naturalWidth || 260) + "px;border-radius:8px";
          img.onload = () => { img.style.width = img.naturalWidth / 2 + "px"; };
          document.body.append(img);
        }
        return true;
      })()`);
      await delay(500);
      const size = await evaluate(`({ width: document.body.scrollWidth, height: document.body.scrollHeight })`) as { width: number; height: number };
      await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
      writeFileSync(strip, await page.capture({ x: 0, y: 0, width: size.width, height: size.height }));
    }
  } finally {
    await opened?.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 300_000);
