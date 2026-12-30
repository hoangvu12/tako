import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { CHROME_PATH } from "./headless-chrome.ts";
import { openSidebarOfFive, sidebarDrag } from "./sidebar-drag.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping sidebar recent drag UI e2e: no Chrome at TAKO_CDP_CHROME");
const shots = process.env.TAKO_SIDEBAR_DRAG_SHOTS;

(enabled ? it : it.skip)("moves a bot to another section by dragging while bots sort by recent activity", async () => {
  const profile = mkdtempSync(join(tmpdir(), "tako-drag-recent-chrome-"));
  let opened: Awaited<ReturnType<typeof openSidebarOfFive>> | undefined;
  try {
    opened = await openSidebarOfFive({ ports: "19800-19890", profile, order: "recent" });
    const { wire, ids, page } = opened, { evaluate } = page;
    const sectionOf = async (name: string) => (await wire()).find((bot) => bot.id === ids[name])?.section ?? "";

    const { centre, mouse, lifted, photograph, dragAndHold } = sidebarDrag(page, ids);
    const sectionOfRow = (name: string) => evaluate(`document.querySelector('[data-sidebar-bot-row="${ids[name]}"]').closest('[data-bot-drop-list]')?.getAttribute('data-bot-drop-list') ?? null`) as Promise<string | null>;
    const shot = async (suffix: string) => {
      if (!shots) return;
      writeFileSync(`${shots}-${suffix}.png`, await photograph());
    };

    const bea = await centre("Bea");
    await dragAndHold(bea, { x: bea.x, y: bea.y + 60 });
    expect(await lifted(), "the row lifts").toBe(true);
    expect(await evaluate(`document.querySelector('[data-bot-drop-line]').style.opacity`), "no line in its own section").toBe("0");
    await mouse("mouseReleased", bea.x, bea.y + 60);
    await delay(420);
    expect(await sectionOf("Bea")).toBe("");

    const atlas = await centre("Atlas"), dodo = await centre("Dodo");
    await dragAndHold(atlas, dodo);
    expect(await lifted()).toBe(true);
    expect(await evaluate(`document.querySelector('[data-bot-drop-line]').style.opacity`), "a line where it will land").toBe("1");
    await shot("lifted");
    await mouse("mouseReleased", dodo.x, dodo.y);
    await delay(420);
    expect(await lifted()).toBe(false);
    await expect.poll(() => sectionOf("Atlas"), { timeout: 5_000 }).toBe("Work");
    await expect.poll(() => sectionOfRow("Atlas"), { timeout: 5_000 }).toBe("Work");
    await delay(300);
    await shot("dropped");
  } finally {
    await opened?.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 300_000);
