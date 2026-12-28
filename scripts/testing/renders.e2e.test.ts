import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vite-plus/test";
import type { Measured } from "./bench-interactions.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the redraw limits: set TAKO_UI_E2E=1 for isolated browser qualification");

const MOST_REDRAWS: Record<string, number> = {
  "Type 21 letters": 750,
  "Open the right side": 200,
  "Drag its edge four times": 70,
  "Close the right side": 250,
  "Switch to a short chat": 250,
  "Switch back to the long chat": 320,
  "Scroll the long chat": 700,
  "Open Settings": 90,
  "Change one switch in Settings": 100,
  "One bot elsewhere answers": 1000,
  "The open bot answers": 1550,
};

const total = (counts: Record<string, number>) => Object.values(counts).reduce((sum, count) => sum + count, 0);
const busiest = (counts: Record<string, number>) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => `${name} ${count}`).join(", ");

(enabled ? it : it.skip)("draws no more components again than it did when each limit was set", async () => {
  const { chrome } = await ensureUiBrowser();
  if (!chrome) throw new Error("needs the pinned Chrome for Testing");
  const folder = mkdtempSync(join(tmpdir(), "tako-renders-"));
  try {
    const out = join(folder, "renders.json");
    await promisify(execFile)(process.execPath, ["--experimental-strip-types", "scripts/bench-desktop.ts",
      "--only", "renders", "--runs", "1", "--bots", "15", "--threads", "120", "--chrome", chrome, "--out", out], { env: { ...process.env, NODE_ENV: "production" }, maxBuffer: 1 << 28 });
    const measured: Record<string, Measured> = JSON.parse(readFileSync(out, "utf8")).renders.now[0];
    const tooMany = Object.entries(MOST_REDRAWS).filter(([moment, most]) => total(measured[moment]!.renders) > most)
      .map(([moment, most]) => `${moment}: ${total(measured[moment]!.renders)} redraws, at most ${most}. Busiest: ${busiest(measured[moment]!.renders)}`);
    expect(tooMany).toEqual([]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 300_000);
