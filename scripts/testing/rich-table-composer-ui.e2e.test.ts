import { expect, it } from "vite-plus/test";
import { startUi, UI_E2E_ENABLED, UI_BROWSER_INSTALLED, type LaunchedUi } from "./launched-ui.ts";

if (!UI_E2E_ENABLED) console.info("skipping rich table composer UI e2e: set TAKO_UI_E2E=1 to install the pinned browser");

const ENTRY = 'textarea[aria-label="Message Pepper"]';
const filler = Array.from({ length: 60 }, (_, index) => `- Reference line ${index + 1}`).join("\n");
const rows = Array.from({ length: 40 }, (_, index) => `| Row ${index + 1} | value ${index + 1} | note ${index + 1} |`).join("\n");
const REPLY = `Reference extract follows.\n\n${filler}\n\n| Label | Value | Note |\n| --- | --- | --- |\n${rows}`;

const PROBE = `(() => {
  const log = document.querySelector('[role="log"]');
  const scroller = log && log.closest('.glass-scroller');
  const header = log ? log.querySelector('thead') : null;
  const entry = document.querySelector('${ENTRY}');
  const composer = document.querySelector('[data-tour="composer"]');
  if (!scroller || !header || !entry || !composer) return { overlap: false, gap: null, hitIsComposer: false, hitInHeader: false };
  const entryRect = entry.getBoundingClientRect();
  const target = entryRect.top + entryRect.height / 2;
  const MARGIN = 4;
  for (let i = 0; i < 40; i += 1) {
    const band = header.getBoundingClientRect();
    if (band.top <= target && band.bottom >= target) break;
    const before = scroller.scrollTop;
    if (band.top > target) {
      scroller.scrollTop = before + Math.ceil(band.top - target + MARGIN);
    } else {
      scroller.scrollTop = before - Math.ceil(target - band.bottom + MARGIN);
    }
    if (scroller.scrollTop === before) break;
  }
  const headerRect = header.getBoundingClientRect();
  const clip = (header.closest('[role="region"]') || header).getBoundingClientRect();
  const left = Math.max(headerRect.left, clip.left, entryRect.left + 2);
  const right = Math.min(headerRect.right, clip.right, entryRect.right - 2);
  const y = entryRect.top + entryRect.height / 2;
  const gap = Math.round(headerRect.top - target);
  const overlap = right - left >= 4 && headerRect.top <= y && headerRect.bottom >= y;
  const hit = overlap ? document.elementFromPoint((left + right) / 2, y) : null;
  return {
    overlap,
    gap,
    hitIsComposer: Boolean(hit) && (hit === composer || composer.contains(hit)),
    hitInHeader: Boolean(hit) && header.contains(hit),
  };
})()`;

(UI_E2E_ENABLED ? it : it.skip)("the sticky table header yields to the message entry field", async () => {
  let launched: LaunchedUi | undefined;
  try {
    launched = await startUi([], { env: { FAKE_CLAUDE_REPLIES: JSON.stringify([REPLY]), FAKE_CLAUDE_TOOL_CALLS: "[]" } });
    const { ui, evaluate } = launched;

    await expect.poll(() => evaluate(`Boolean(document.querySelector('${ENTRY}'))`), { timeout: 15_000 }).toBe(true);
    await ui("type", "--name", "Message Pepper", "--text", "Show the reference table.");
    await ui("press", "--keys", "Enter");
    const settled = await ui("wait-settle", "--timeout", "60");
    expect(settled).toMatchObject({ ok: true, status: "settled" });

    await expect.poll(() => evaluate(`Boolean(document.querySelector('[role="log"] thead'))`), { timeout: 15_000 }).toBe(true);

    const probeState = async () => (await evaluate(PROBE)) as { overlap: boolean; gap: number | null; hitIsComposer: boolean; hitInHeader: boolean };
    await expect.poll(probeState, { timeout: 20_000, interval: 250 }).toMatchObject({ overlap: true });
    const state = await probeState();
    expect(state).toMatchObject({ overlap: true, hitIsComposer: true, hitInHeader: false });
  } finally {
    await launched?.close();
  }
}, UI_BROWSER_INSTALLED ? 360_000 : 720_000);
