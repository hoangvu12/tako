import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../control-tako.ts";
import { CHROME_PATH, openHeadlessChrome } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";
import { sidebarDrag } from "./sidebar-drag.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping sidebar recent drag UI e2e: no Chrome at TAKO_CDP_CHROME");
const NAMES = ["Atlas", "Bea", "Cleo", "Dodo", "Echo"];
const shots = process.env.TAKO_SIDEBAR_DRAG_SHOTS;

(enabled ? it : it.skip)("moves a bot to another section by dragging while bots sort by recent activity", async () => {
  const fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_PORTS: process.env.TAKO_TEST_PORTS ?? "19800-19890" });
  let ui: MountedPreview | undefined;
  const profile = mkdtempSync(join(tmpdir(), "tako-drag-recent-chrome-"));
  let page: Awaited<ReturnType<typeof openHeadlessChrome>> | undefined;
  try {
    const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
    for (const name of NAMES) await runControlTako(["new-bot", "--name", name, "--url", fixture.info.url]);
    await api("PATCH", "/api/config", { language: "en" });
    const wire = async () => (await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string; name: string; section?: string }> }).bots;
    const all = await wire();
    const ids = Object.fromEntries(NAMES.map((name) => [name, all.find((bot) => bot.name === name)!.id]));
    await api("POST", "/api/sidebar-sections", { name: "Work", botIds: [ids.Dodo, ids.Echo] });
    const sectionOf = async (name: string) => (await wire()).find((bot) => bot.id === ids[name])?.section ?? "";

    ui = await mountPreview(fixture, { entry: "/scripts/testing/sidebar-groups-preview.tsx", route: "/__sidebar-groups.html", title: "Isolated sidebar drag", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until } = page;
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
    await send("Page.navigate", { url: `${ui.previewUrl}?skin=daylight` });
    await until(`document.querySelector('[data-sidebar-bot-row="${ids.Echo}"]')`);
    await evaluate(`localStorage.setItem("tako.sidebarBotOrder", "recent"); window.dispatchEvent(new Event("tako-sidebar-bot-order"))`);
    await delay(800);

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
    page?.close();
    await ui?.close();
    await fixture.close();
    await delay(300);
    rmSync(profile, { recursive: true, force: true });
  }
}, 300_000);
