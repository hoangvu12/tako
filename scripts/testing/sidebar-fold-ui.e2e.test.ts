import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlTako } from "../control-tako.ts";
import { CHROME_PATH, openHeadlessChrome } from "./headless-chrome.ts";
import { fixtureApi, mountPreview, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1" || existsSync(CHROME_PATH);
if (!enabled) console.info("skipping sidebar fold UI e2e: no Chrome at TAKO_CDP_CHROME");
const NAMES = ["Atlas", "Bea", "Cleo", "Dodo", "Echo", "Finn"];
const FOLDED = ["Cleo", "Dodo"];

const WATCH_PICTURES = `window.watchPictures = (names, ms) => new Promise((done) => {
  const aside = document.querySelector("aside[data-sidebar]");
  const shownAt = (node) => {
    const whole = node.getBoundingClientRect();
    const box = { top: whole.top, bottom: whole.bottom, left: whole.left, right: whole.right };
    let opacity = 1;
    for (let at = node; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.display === "none" || (at === node && style.visibility === "hidden")) return null;
      opacity *= parseFloat(style.opacity);
      const outer = at.getBoundingClientRect();
      const inset = /^inset\\(([^)]*)\\)/.exec(style.clipPath);
      const [top, right = top, bottom = top, left = right] = inset ? inset[1].split(/\\s+/).map(parseFloat) : [0, 0, 0, 0];
      if (inset || (at !== node && style.overflowY !== "visible")) {
        box.top = Math.max(box.top, outer.top + top); box.bottom = Math.min(box.bottom, outer.bottom - bottom);
        box.left = Math.max(box.left, outer.left + left); box.right = Math.min(box.right, outer.right - right);
      }
      if (at === aside) break;
    }
    return opacity < 0.3 || box.bottom - box.top < 4 || box.right - box.left < 4 ? null : Math.round((whole.top + whole.bottom) / 2);
  };
  const frames = [];
  const start = performance.now();
  const tick = () => {
    const frame = {};
    for (const node of aside.querySelectorAll("[data-morph^='bot:'], [data-morph-fly^='bot:']")) {
      const name = names[(node.dataset.morph ?? node.dataset.morphFly).slice(4)];
      const y = shownAt(node);
      if (name && y !== null) (frame[name] ??= []).push(y);
    }
    frames.push(frame);
    if (performance.now() - start < ms) requestAnimationFrame(tick); else done(frames);
  };
  requestAnimationFrame(tick);
});`;

(enabled ? it : it.skip)("keeps every bot's picture at its height while the list closes and opens, and never shows a folded section's bots", async () => {
  const fixture = await launchVerificationServer({ ...process.env, TAKO_TEST_PORTS: process.env.TAKO_TEST_PORTS ?? "19800-19890" });
  let ui: MountedPreview | undefined;
  const profile = mkdtempSync(join(tmpdir(), "tako-fold-chrome-"));
  let page: Awaited<ReturnType<typeof openHeadlessChrome>> | undefined;
  try {
    const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
    for (const name of NAMES) await runControlTako(["new-bot", "--name", name, "--url", fixture.info.url]);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string; name: string }> };
    const id = (name: string) => bots.find((bot) => bot.name === name)!.id;
    const names = Object.fromEntries(NAMES.map((name) => [id(name), name]));
    await api("POST", "/api/sidebar-sections", { name: "Work", botIds: FOLDED.map(id) });
    await api("POST", "/api/sidebar-sections", { name: "Play", botIds: [id("Echo"), id("Finn")] });

    ui = await mountPreview(fixture, { entry: "/scripts/testing/sidebar-groups-preview.tsx", route: "/__sidebar-fold.html", title: "Isolated sidebar fold", logLevel: "warn" });
    page = await openHeadlessChrome(profile);
    const { send, evaluate, until } = page;
    await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH_PICTURES });
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url: `${ui.previewUrl}?skin=daylight&rail=0` });
    await until(`document.querySelector('aside[data-sidebar] [data-sidebar-bot-row="${id("Finn")}"]')`);
    await delay(800);
    await evaluate(`[...document.querySelectorAll("aside[data-sidebar] button[aria-expanded]")].find((button) => button.textContent.trim().startsWith("Work")).click()`);
    await until(`!document.querySelector('aside[data-sidebar] [data-sidebar-bot-row="${id("Cleo")}"]')`, 5_000);
    await delay(400);

    const pictures = async () => (await evaluate(`window.watchPictures(${JSON.stringify(names)}, 0)`) as Array<Record<string, number[]>>)[0]!;
    const turnTheList = async () => {
      const key = { key: "\\", code: "Backslash", windowsVirtualKeyCode: 220, modifiers: 2 };
      await evaluate(`window.watching = window.watchPictures(${JSON.stringify(names)}, 900); true`);
      await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
      return await evaluate("window.watching") as Array<Record<string, number[]>>;
    };
    const width = () => evaluate(`document.querySelector("aside[data-sidebar]").getBoundingClientRect().width`) as Promise<number>;

    const opened = await pictures();
    expect(Object.keys(opened).sort(), "the folded section's bots are not listed").toEqual(NAMES.filter((name) => !FOLDED.includes(name)));
    const openWidth = await width();
    for (const move of ["closing", "opening"]) {
      const frames = await turnTheList();
      expect(await width() < openWidth, `${move} turned the list`).toBe(move === "closing");
      expect(frames.length, "frames were sampled").toBeGreaterThan(10);
      frames.forEach((frame, index) => {
        for (const [name, heights] of Object.entries(frame)) {
          expect(FOLDED, `${name} shows on frame ${index} while ${move}`).not.toContain(name);
          for (const y of heights) expect(Math.abs(y - opened[name]![0]!), `${name} is at ${y}, not ${opened[name]![0]}, on frame ${index} while ${move}`).toBeLessThanOrEqual(1);
        }
      });
      expect(await pictures(), `after ${move}`).toEqual(opened);
    }
  } finally {
    await page?.close();
    await ui?.close();
    await fixture.close();
    rmSync(profile, { recursive: true, force: true });
  }
}, 240_000);
