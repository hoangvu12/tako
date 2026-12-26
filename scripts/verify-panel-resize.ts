// The right side's resizable edge in the full app: a real pointer drag, a double-click and the arrow keys against a
// disposable fake-engine server, photographed narrow, default and wide in light and dark with a headless Chrome in a
// throwaway profile. Run: node --experimental-strip-types scripts/verify-panel-resize.ts <dir>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchVerificationServer, runControlTako } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./testing/preview-fixture.ts";

const shots = resolve(process.argv[2] ?? "panel-resize-shots");
const [WIDTH, HEIGHT] = [1440, 900];

const fixture = await launchVerificationServer();
let ui: MountedPreview | undefined;
try {
  await runControlTako(["new-bot", "--name", "Research", "--url", fixture.info.url]);
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("PATCH", "/api/config", { language: "en" });
  const { bots } = await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string }> };
  await api("PATCH", `/api/bots/${bots[0]!.id}`, { color: "blue" });
  ui = await mountPreview(fixture, { entry: "/scripts/testing/threads-preview.tsx", route: "/__threads.html", title: "Panel resize", logLevel: "warn" });
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-panel-resize-chrome-"));
  const chrome = await openHeadlessChrome(profile);
  const mouse = (type: string, x: number, y: number, clickCount = 1) =>
    chrome.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  const shoot = async (file: string) => writeFileSync(file, await chrome.capture({ x: 0, y: 0, width: WIDTH, height: HEIGHT }));
  try {
    await chrome.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
    const failures: string[] = [];
    const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
    const edgeX = () => chrome.evaluate(`document.querySelector('[data-side-column] [role="separator"]').getBoundingClientRect().left + 3`) as Promise<number>;
    const panelWidth = () => chrome.evaluate(`Math.round(document.querySelector('[data-side-column]').getBoundingClientRect().width)`) as Promise<number>;
    const open = async (skin: string, stored: number | null, tab = "Details") => {
      await chrome.send("Page.navigate", { url: ui!.previewUrl });
      await chrome.until(`Boolean(document.querySelector('main'))`);
      await chrome.evaluate(`localStorage.setItem('tako-skin', ${JSON.stringify(skin)}); localStorage.setItem('tako.rightSide.v1', ${JSON.stringify(JSON.stringify({ draggedWidth: stored }))})`);
      await chrome.send("Page.reload");
      await chrome.until(`Boolean(document.querySelector('button[aria-label="Open Research\\'s profile"]'))`);
      await delay(800);
      await chrome.evaluate(`void (document.querySelector('#bot-panel') || document.querySelector('button[aria-label="Open Research\\'s profile"]').click())`);
      await chrome.until(`document.querySelector('[data-panel-slot="open"]')?.getBoundingClientRect().width >= 280`);
      await chrome.evaluate(`[...document.querySelectorAll('#bot-panel [role="tab"]')].find((t) => t.textContent === ${JSON.stringify(tab)})?.click()`);
      await delay(1200);
    };

    await open("daylight", null);
    check(await panelWidth() === 576, "opens at half of the room beside the bot list");
    const hits = await chrome.evaluate(`(() => { const edge = document.querySelector('[data-side-column] [role="separator"]'); const r = edge.getBoundingClientRect();
      return [r.left + 1, r.left + r.width - 1].every((x) => [40, 300, 850].every((y) => document.elementFromPoint(x, y) === edge)) && r.width === 8 && getComputedStyle(edge).cursor === 'col-resize'; })()`);
    check(hits === true, "the 8px edge takes the pointer top to bottom, with the col-resize cursor");
    let x = await edgeX();
    await mouse("mouseMoved", x, 400);
    await delay(250);
    check(await chrome.evaluate(`getComputedStyle(document.querySelector('[data-side-column] [role="separator"]'), '::after').backgroundColor !== 'rgba(0, 0, 0, 0)'`) === true, "a hover draws its line");
    await mouse("mousePressed", x, 400);
    for (let step = 1; step <= 12; step++) { await mouse("mouseMoved", x - step * 15, 400); await delay(16); }
    await mouse("mouseReleased", x - 180, 400);
    await delay(300);
    check(await panelWidth() === 756, `a drag of 180px leaves it at 756px (${await panelWidth()})`);
    check(await chrome.evaluate(`JSON.parse(localStorage.getItem('tako.rightSide.v1')).draggedWidth`) === 756, "and keeps 756 for the next open");
    x = await edgeX();
    await mouse("mousePressed", x, 400);
    for (let step = 1; step <= 20; step++) { await mouse("mouseMoved", x - step * 60, 400); await delay(16); }
    await mouse("mouseReleased", x - 1200, 400);
    await delay(300);
    const chat = await chrome.evaluate(`Math.round(document.querySelector('main').getBoundingClientRect().width)`) as number;
    check(chat === 300, `dragged far left, the chat keeps ${chat}px`);
    x = await edgeX();
    await mouse("mousePressed", x, 400, 1);
    await mouse("mouseReleased", x, 400, 1);
    await mouse("mousePressed", x, 400, 2);
    await mouse("mouseReleased", x, 400, 2);
    await delay(300);
    check(await panelWidth() === 576, "a double-click puts it back at half");
    await chrome.evaluate(`document.querySelector('[data-side-column] [role="separator"]').focus()`);
    await chrome.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await chrome.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 });
    await delay(200);
    check(await chrome.evaluate(`document.querySelector('[data-side-column] [role="separator"]').getAttribute('aria-valuenow')`) === "592", "the left arrow widens it by 16px, and says so");

    await open("daylight", 360, "Computer");
    const before = await chrome.evaluate(`Math.round(document.querySelector('#bot-panel [role="tabpanel"]')?.getBoundingClientRect().width ?? 0)`) as number;
    x = await edgeX();
    await mouse("mousePressed", x, 400);
    for (let step = 1; step <= 10; step++) { await mouse("mouseMoved", x - step * 20, 400); await delay(16); }
    await mouse("mouseReleased", x - 200, 400);
    await delay(400);
    const after = await chrome.evaluate(`Math.round(document.querySelector('#bot-panel [role="tabpanel"]')?.getBoundingClientRect().width ?? 0)`) as number;
    check(after - before === 200, `the Computer tab follows the edge (${before} to ${after}px)`);

    const sizes: Array<[string, number | null]> = [["least", 280], ["default", null], ["wide", 700]];
    for (const skin of ["daylight", "midnight"]) for (const [name, stored] of sizes) {
      await open(skin, stored);
      const file = join(shots, `panel-resize-${name}-${skin === "daylight" ? "light" : "dark"}.png`);
      await shoot(file);
      console.log(file, await panelWidth());
    }
    await open("midnight", 500, "Computer");
    await mouse("mouseMoved", await edgeX(), 400);
    await delay(300);
    await shoot(join(shots, "panel-resize-computer-hover-dark.png"));
    if (failures.length) { process.exitCode = 1; console.log(`${failures.length} failed`); }
  } finally {
    await chrome.close();
    rmSync(profile, { recursive: true, force: true });
  }
} finally {
  await ui?.close();
  await fixture.close();
}
