import { setTimeout as sleep } from "node:timers/promises";

import { medianLow } from "../bench-common.ts";
import { TRANSCRIPT_BOX, type Page } from "./bench-desktop-page.ts";
import { recorder, type Measured } from "./bench-interactions.ts";

const COMPOSER = "[data-tour=composer] textarea", PILL = "[data-chathead-pill]", EDGE = "[data-panel-resize]", SWITCH = "[data-settings-sheet] [role=switch]:enabled";
const row = (botId: string) => `[data-sidebar-bot-row="${botId}"]`;

export async function moments(page: Page, seed: { bigBotId: string; otherBotId: string; bigLastMessageId: string; quietBotIds: string[] }, turns: (botIds: string[]) => Promise<void>) {
  const { results, click, expect, measure } = recorder(page);
  const newestOfLongChat = `document.querySelector('[data-mid="${seed.bigLastMessageId}"]')`;
  await click(row(seed.bigBotId));
  await expect(newestOfLongChat);
  await sleep(1_000);

  await page.evaluate(`document.querySelector('${COMPOSER}').focus()`);
  await measure("Type 21 letters", async () => {
    for (const text of "Write a report please") { await page.send("Input.insertText", { text }); await sleep(50); }
  });
  await expect(`document.querySelector('${COMPOSER}').value.endsWith('please')`);

  await measure("Open the right side", () => click(PILL));
  await expect(`document.querySelector('${EDGE}')`);
  await sleep(600);
  await measure("Drag its edge four times", async () => {
    for (const distance of [-96, 96, -96, 96]) {
      const { x, y } = await page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector('${EDGE}').getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
      const mouse = (type: string, shift: number) => page.send("Input.dispatchMouseEvent", { type, x: x + shift, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
      await mouse("mousePressed", 0);
      for (let step = 1; step <= 16; step += 1) await mouse("mouseMoved", distance * step / 16);
      await mouse("mouseReleased", distance);
    }
  });
  await measure("Close the right side", () => click(PILL));
  await expect(`!document.querySelector('${EDGE}')`);

  await measure("Switch to a short chat", () => click(row(seed.otherBotId)));
  await expect(`!${newestOfLongChat} && document.querySelector('[data-mid]')`);
  await measure("Switch back to the long chat", () => click(row(seed.bigBotId)));
  await expect(newestOfLongChat);
  await sleep(600);

  const box = await page.evaluate<{ x: number; y: number; top: number }>(TRANSCRIPT_BOX);
  await measure("Scroll the long chat", async () => {
    for (let turn = 0; turn < 60; turn += 1) {
      await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: -300 });
      await sleep(16);
    }
  });
  await expect(`window.__benchScroller.scrollTop < ${box.top}`);
  await page.evaluate("window.__benchScroller.scrollTop = window.__benchScroller.scrollHeight");
  await sleep(500);

  const showAccountMenu = async () => { await click("[data-sidebar-account]"); await expect("document.querySelector('[role=menuitem]')"); };
  const pickSettings = () => page.evaluate("[...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent.includes('Settings')).click()");
  await showAccountMenu();
  await measure("Open Settings", pickSettings);
  await expect(`document.querySelector('${SWITCH}')`);
  const before = await page.evaluate<string>(`document.querySelector('${SWITCH}').getAttribute('aria-checked')`);
  await measure("Change one switch in Settings", () => click(SWITCH));
  await expect(`document.querySelector('${SWITCH}').getAttribute('aria-checked') !== '${before}'`);
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await expect("!document.querySelector('[data-settings-sheet]')");
  await sleep(600);

  await measure("One bot elsewhere answers", () => turns(seed.quietBotIds.slice(0, 1)));
  await measure("Four bots elsewhere answer at once", () => turns(seed.quietBotIds));
  await measure("The open bot answers", () => turns([seed.bigBotId]));

  await showAccountMenu();
  await pickSettings();
  await expect(`document.querySelector('${SWITCH}')`);
  await sleep(600);
  await measure("One bot answers behind Settings", () => turns(seed.quietBotIds.slice(0, 1)));
  await click("[data-settings-page=advanced]");
  await expect(`document.querySelector('[data-settings-page=advanced][aria-current=page]') && document.querySelector('${SWITCH}')`);
  await sleep(600);
  await measure("Save a setting on the server", async () => { await click(SWITCH); await sleep(1_000); });
  return results;
}

const NUMBERS: Array<[title: string, of: (moment: Measured) => number, digits?: number]> = [
  ["commits", (moment) => moment.commits],
  ["mounted", (moment) => sum(moment.mounts)],
  ["rendered again", (moment) => sum(moment.renders)],
  ["of those for nothing", (moment) => sum(moment.forNothing)],
  ["React ms", (moment) => moment.react],
  ["main thread ms", (moment) => moment.samples.reduce((total, sample) => total + sample.work, 0) - moment.probe],
  ["frame p95 ms", (moment) => moment.p95!, 1],
  ["worst frame ms", (moment) => moment.worst!],
];
const sum = (counts: Record<string, number>) => Object.values(counts).reduce((total, count) => total + count, 0);

export function rendersTable(runs: Record<string, Array<Record<string, Measured>>>): string {
  const lines = [`| Moment | App | ${NUMBERS.map(([title]) => title).join(" | ")} |`, `|---|---|${NUMBERS.map(() => "---:|").join("")}`];
  const names = Object.keys(Object.values(runs)[0]![0]!);
  for (const name of names) for (const [app, taken] of Object.entries(runs)) {
    const cells = NUMBERS.map(([, of, digits = 0]) => {
      const values = taken.map((run) => of(run[name]!)), shown = (value: number) => value.toFixed(digits);
      return `${shown(medianLow(values))} (${shown(Math.min(...values))} to ${shown(Math.max(...values))})`;
    });
    lines.push(`| ${name} | ${app} | ${cells.join(" | ")} |`);
  }
  for (const [app, taken] of Object.entries(runs)) for (const name of names) {
    const { renders, forNothing, self, why } = taken[0]![name]!;
    const busiest = Object.entries(renders).sort((a, b) => b[1] - a[1]).slice(0, 12);
    lines.push("", `**${name}, ${app}, first run**`, "", "| Component | rendered again | for nothing | own ms | why |", "|---|---:|---:|---:|---|",
      ...busiest.map(([component, count]) => `| ${component} | ${count} | ${forNothing[component] ?? 0} | ${(self[component] ?? 0).toFixed(1)} | ${Object.entries(why[component]!).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([reason, times]) => `${reason} ${times}`).join(", ")} |`));
  }
  return lines.join("\n");
}
