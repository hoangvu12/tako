// Departments in the sidebar of the real app, against a disposable fake-engine server: how they look, a bot's menu,
// naming and deleting one. Dragging is covered by scripts/testing/sidebar-drag-ui.e2e.test.ts.
// Run: node --experimental-strip-types scripts/verify-sidebar-groups.ts [--shots <dir> [--only <view,view>]]
// With --shots it photographs each view with a headless Chrome in a throwaway profile (TAKO_CDP_CHROME, else the
// installed Google Chrome) at twice 1280x800 and exits; without, it prints the preview's address and waits.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchVerificationServer, runControlTako } from "./control-tako.ts";
import { openHeadlessChrome, type HeadlessPage } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, parkUntilSignal, type MountedPreview } from "./testing/preview-fixture.ts";

const at = process.argv.indexOf("--shots");
const shots = at === -1 ? null : resolve(process.argv[at + 1] ?? "");
const onlyAt = process.argv.indexOf("--only");
const only = onlyAt === -1 ? null : new Set((process.argv[onlyAt + 1] ?? "").split(",").filter(Boolean));
const [WIDTH, HEIGHT, CLIP] = [1280, 800, 640];
const BOTS: Record<string, string> = { Research: "pink", Inbox: "teal", Writer: "yellow", Travel: "blue", Recipes: "coral" };
const NAMES = Object.keys(BOTS);

type Setup = "plain" | "departments";
const VIEWS: Array<{ name: string; setup: Setup; act?: string; ready?: string; skins?: string[]; wide?: true }> = [
  { name: "rest-simple", setup: "plain", skins: ["daylight", "midnight"] },
  { name: "departments-simple", setup: "departments", skins: ["daylight", "midnight"] },
  { name: "menu-simple", setup: "departments", act: "menu('Inbox')", ready: "[data-bot-menu]" },
  { name: "menu-move-simple", setup: "departments", act: "menu('Inbox'); await pause(300); document.querySelector('[data-bot-menu-move]').click()", ready: "[data-bot-menu-flyout='move']", skins: ["daylight", "midnight"] },
  { name: "menu-move-member-simple", setup: "departments", act: "menu('Writer'); await pause(300); document.querySelector('[data-bot-menu-move]').click()", ready: "[data-bot-menu-flyout='move']" },
  { name: "rename-simple", setup: "departments", act: "teamMenu('Work'); await pause(300); item('Rename department').click()", ready: "[data-section-name-field]" },
  { name: "delete-simple", setup: "departments", act: "teamMenu('Work'); await pause(300); item('Delete department').click()", ready: "[role='dialog'], [role='alertdialog']", wide: true },
];

const helpers = (ids: Record<string, string>) => `
  const ids = ${JSON.stringify(ids)};
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const row = (name) => document.querySelector('[data-sidebar-bot-row="' + ids[name] + '"]');
  const header = (name) => document.querySelector('[data-section="' + name + '"]');
  const item = (label) => [...document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent.trim() === label);
  const menu = (name) => { const box = row(name).getBoundingClientRect(); row(name).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 60, clientY: box.top + box.height / 2 })); };
  const teamMenu = (name) => { const box = header(name).getBoundingClientRect(); header(name).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.bottom })); };
`;

async function shoot(page: HeadlessPage, url: string, file: string, act: string | undefined, ready: string | undefined, ids: Record<string, string>, width = CLIP) {
  await page.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false });
  await page.send("Page.navigate", { url });
  await page.until(`Boolean(document.querySelector('[data-sidebar-bot-row="${ids.Inbox}"]'))`);
  await delay(900);
  if (act) await page.evaluate(`(async () => { ${helpers(ids)}\n${act}; })()`);
  if (ready) await page.until(`Boolean(document.querySelector(${JSON.stringify(ready)}))`);
  await delay(700);
  writeFileSync(file, await page.capture({ x: 0, y: 0, width, height: HEIGHT }));
}

const fixture = await launchVerificationServer();
let ui: MountedPreview | undefined;
try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  for (const name of NAMES) await runControlTako(["new-bot", "--name", name, "--url", fixture.info.url]);
  await api("PATCH", "/api/config", { language: "en" });
  const { bots } = await api("GET", "/api/bots?messages=0") as { bots: Array<{ id: string; name: string }> };
  const ids = Object.fromEntries(NAMES.map((name) => [name, bots.find((bot) => bot.name === name)!.id]));
  for (const name of NAMES) await api("PATCH", `/api/bots/${ids[name]}`, { color: BOTS[name] });
  const fleet = bots.map((bot) => bot.id);
  const setUp = async (setup: Setup) => {
    for (const section of (await api("GET", "/api/sidebar-sections")).sections as string[]) {
      await api("DELETE", `/api/sidebar-sections?section=${encodeURIComponent(section)}`);
    }
    await api("PUT", "/api/bots/order", { botIds: fleet });
    if (setup === "plain") return;
    await api("POST", "/api/sidebar-sections", { name: "Work", botIds: [ids.Research, ids.Writer] });
    await api("POST", "/api/sidebar-sections", { name: "Home", botIds: [ids.Travel, ids.Recipes] });
  };
  ui = await mountPreview(fixture, { entry: "/scripts/testing/sidebar-groups-preview.tsx", route: "/__sidebar-groups.html", title: "Isolated sidebar departments", logLevel: "warn" });
  if (!shots) {
    await setUp("departments");
    console.log(JSON.stringify({ ...fixture.info, previewUrl: ui.previewUrl, ids }, null, 2));
    await parkUntilSignal();
  } else {
    mkdirSync(shots, { recursive: true });
    const profile = mkdtempSync(join(tmpdir(), "tako-groups-chrome-"));
    const chrome = await openHeadlessChrome(profile);
    try {
      for (const view of VIEWS.filter((entry) => !only || only.has(entry.name))) for (const skin of view.skins ?? ["daylight"]) {
        const file = join(shots, `${view.name}-${skin}.png`);
        await setUp(view.setup);
        await shoot(chrome, `${ui.previewUrl}?skin=${skin}`, file, view.act, view.ready, ids, view.wide ? WIDTH : CLIP);
        console.log(file);
      }
    } finally {
      await chrome.close();
      rmSync(profile, { recursive: true, force: true });
    }
  }
} finally {
  await ui?.close();
  await fixture.close();
}
