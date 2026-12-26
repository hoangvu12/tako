// Renders the talk box (apps/desktop/talk-panel.mjs) in headless Chrome for every state, light and dark, into
// TAKO_UI_EVIDENCE_DIR or a new temporary folder it prints. The viewport is the box's own window: 400 px wide and as tall as the card,
// 56 to 240 px, at 2x. Each skin is rendered with macOS's appearance emulated the other way round, so the pictures show
// the box following the app's skin. Reduced motion is on, so the listening ring is still.
//
//   node scripts/talk-box-evidence.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { replyPreview, TALK_PANEL, talkPanelHtml } from "../apps/desktop/talk-panel.mjs";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { TALK_TEXT } from "../apps/desktop/talk-session.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = process.env.TAKO_UI_EVIDENCE_DIR ?? mkdtempSync(join(tmpdir(), "talk-shortcut-"));
mkdirSync(out, { recursive: true });
console.log(`pictures in ${out}`);
const asked = "what's on my calendar today";
const STATES = [
  ["listening", { state: "listening", text: "" }],
  ["listening-words", { state: "listening", text: asked }],
  ["sending", { state: "sending", text: asked }],
  ["thinking", { state: "thinking", text: asked }],
  ["reply", { state: "reply", text: "Standup at 10, then lunch with Sam at 1. Nothing after 4." }],
  ["reply-long", { state: "reply", text: "Here is a fairly long answer so the card grows. ".repeat(12) }],
  ["reply-wide", { state: "reply", text: "今日の予定は十時のスタンドアップと一時のランチです。".repeat(20) }],
  ["needs-you", { state: "needs-you", text: "Approve the file write to ~/Desktop/report.md" }],
  ["still-working", { state: "still-working", text: "" }],
  ["error", { state: "error", text: TALK_TEXT.moved }],
];
const BACKDROP = { light: { r: 222, g: 222, b: 222, a: 1 }, dark: { r: 40, g: 40, b: 40, a: 1 } };

const scratch = mkdtempSync(join(tmpdir(), "talk-box-evidence-"));
/** The mascot at the 56 px the app inlines (talk-panel.mjs resizes it with nativeImage; here macOS's sips does). */
function mascot() {
  const icon = join(root, "apps/desktop/resources/app-icon.png"), small = join(scratch, "mascot.png");
  try {
    execFileSync("sips", ["-z", "56", "56", icon, "--out", small], { stdio: "ignore" });
    return readFileSync(small).toString("base64");
  } catch {
    return readFileSync(icon).toString("base64");
  }
}

const page = await openHeadlessChrome(join(scratch, "profile"));
try {
  await page.send("Page.enable");
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(talkPanelHtml(mascot()))}`;
  for (const theme of ["light", "dark"]) {
    await page.send("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: theme === "light" ? "dark" : "light" },
      { name: "prefers-reduced-motion", value: "reduce" },
    ] });
    await page.send("Emulation.setDefaultBackgroundColorOverride", { color: BACKDROP[theme] });
    for (const [name, view] of STATES) {
      await page.send("Emulation.setDeviceMetricsOverride", { width: TALK_PANEL.width, height: TALK_PANEL.maxHeight, deviceScaleFactor: 2, mobile: false });
      const loaded = new Promise((resolve) => { const off = page.on("Page.loadEventFired", () => { off(); resolve(); }); });
      await page.send("Page.navigate", { url });
      await loaded;
      const card = await page.evaluate(`render(${JSON.stringify({ ...view, text: replyPreview(view.text), theme })})`);
      const height = Math.min(TALK_PANEL.maxHeight, Math.max(TALK_PANEL.minHeight, card));
      await page.send("Emulation.setDeviceMetricsOverride", { width: TALK_PANEL.width, height, deviceScaleFactor: 2, mobile: false });
      writeFileSync(join(out, `${theme}-${name}.png`), await page.capture());
      console.log(`${theme}-${name}.png  card ${card} px, box ${height} px`);
    }
  }
} finally {
  await page.close();
  rmSync(scratch, { recursive: true, force: true });
}
