import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { NOTICES } from "../../apps/web/src/lib/notices.ts";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { openGalleryTab, type GalleryTab } from "./chat-gallery/cdp.ts";
import { ensureUiBrowser } from "./control-tako-ui.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type MountedPreview } from "./preview-fixture.ts";

const enabled = process.env.TAKO_UI_E2E === "1";
if (!enabled) console.log("skipping the smoothness check: set TAKO_UI_E2E=1 for isolated browser qualification");

const FIRST_LINK = "a.chat-link";
const LINK_CARD = "[data-link-preview]";
const SHEET = '[data-panel-modal="voice-first-run"]';
const STILL = { composer: ".composer-pill", dock: "[data-grok-inset]", chat: FIRST_LINK };
const LINK_LEADS_TO = "https://tracker.example.net/landing?from=chat";

(enabled ? it : it.skip)("moves neither the composer nor the chat while menus, a sheet and a link's card come and go", async () => {
  let fixture: VerificationServer | undefined;
  let preview: MountedPreview | undefined;
  let tab: GalleryTab | undefined;
  try {
    const tools = await ensureUiBrowser();
    if (!tools.chrome) throw new Error("needs the pinned Chrome for Testing");
    fixture = await launchVerificationServer(process.env);
    const api = fixtureApi(fixture.info.url);
    await api("PATCH", "/api/config", { language: "en" });
    const { bots } = await api("GET", "/api/bots");
    const starter = bots.find((bot: { hidden?: boolean }) => !bot.hidden);
    await api("PATCH", `/api/bots/${starter.id}`, { welcomed: true });
    preview = await mountPreview(fixture, {
      entry: "/scripts/testing/smoothness-preview.tsx", route: "/__smoothness.html", title: "Smoothness", logLevel: "warn", hmr: false,
      extraRoutes: [{ path: "/api/link-preview", method: "GET", handler: (_req, res) => {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ preview: { url: LINK_LEADS_TO, title: "Getting started", description: "Install it, sign in, and send your first message.", siteName: null, image: null, video: false } }));
      } }],
    });
    tab = await openGalleryTab(tools.chrome, join(fixture.info.dataDir, "chrome"), fixture.info.dataDir, NOTICES);
    const { request, evaluate } = tab;
    await request("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    const errors: string[] = [];
    tab.on((method, params) => {
      const said = method === "Runtime.exceptionThrown" ? params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text : "";
      if (said && !said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    const isShown = (selector: string) => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    const settled = () => expect.poll(() => evaluate(`document.getAnimations().some((one) => one.playState === "running" && one.effect?.getComputedTiming().iterations !== Infinity)`)).toBe(false);
    const open = async (query: string, width = 900, height = 560) => {
      await request("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await request("Page.navigate", { url: `${preview!.previewUrl}?${query}` });
      await expect.poll(() => isShown('button[aria-label="Start dictation"]'), { timeout: 60_000 }).toBe(true);
      await evaluate("document.fonts.ready.then(() => true)");
      await settled();
    };
    const keepsStill = async (name: string, act: () => Promise<unknown>, comesOrGoes: string, shown: boolean) => {
      await evaluate(`window.__watch(${JSON.stringify(STILL)})`);
      await act();
      await expect.poll(() => isShown(comesOrGoes), { message: name }).toBe(shown);
      await settled();
      const { places, shifts } = await evaluate("window.__watched()") as { places: Record<string, string[]>; shifts: Array<{ value: number; input: boolean; sources: string[] }> };
      expect(shifts.filter((shift) => !shift.input), `${name}: what moved by itself`).toEqual([]);
      for (const [what, seen] of Object.entries(places)) expect(seen, `${name}: where the ${what} was`).toHaveLength(1);
    };
    const press = async (key: string, text?: string, code = key) => {
      await request("Input.dispatchKeyEvent", { type: "keyDown", key, code, ...(text ? { text, unmodifiedText: text } : { windowsVirtualKeyCode: 8 }) });
      await request("Input.dispatchKeyEvent", { type: "keyUp", key, code });
    };
    const erase = () => press("Backspace");
    const click = (selector: string) => () => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const moveTo = (point: { x: number; y: number }) => request("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    const typesAndClears = async (width: string) => {
      await evaluate(`document.querySelector("textarea").focus()`);
      await keepsStill(`typing, ${width}`, () => press("h", "h", "KeyH"), "[data-composer-send]", true);
      await keepsStill(`clearing, ${width}`, erase, "[data-composer-send]", false);
    };

    await open("skin=grok");
    await typesAndClears("wide");
    await keepsStill("the @ menu", () => press("@", "@", "Digit2"), "[data-composer-send]", true);
    await keepsStill("the @ menu closing", erase, "[data-composer-send]", false);
    await keepsStill("the / menu", () => press("/", "/", "Slash"), "[data-composer-send]", true);
    await keepsStill("the / menu closing", erase, "[data-composer-send]", false);

    await open("skin=grok&firstRun=1");
    await keepsStill("the first voice sheet", click("[data-voice-mic]"), SHEET, true);
    await keepsStill("the first voice sheet closing", click(`${SHEET} [data-autofocus]`), SHEET, false);

    await open("skin=grok");
    const link = await evaluate(`(() => { const { x, y, width, height } = document.querySelector("${FIRST_LINK}").getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
    await keepsStill("a link's card", () => moveTo(link), LINK_CARD, true);
    const card = await evaluate(`document.querySelector("${LINK_CARD}").textContent`);
    expect(card).toContain("example.com");
    expect(card).not.toContain("tracker.example.net");
    await keepsStill("a link's card closing", () => moveTo({ x: 880, y: 20 }), LINK_CARD, false);

    const rowHeight = () => evaluate(`document.querySelector("[data-composer-row]").getBoundingClientRect().height`);
    await open("skin=grok", 390, 700);
    const withAShortName = await rowHeight();
    await api("PATCH", `/api/bots/${starter.id}`, { name: "Research Assistant Extraordinaire" });
    await open("skin=grok", 390, 700);
    expect(await rowHeight()).toBe(withAShortName);
    await typesAndClears("on a phone");
    expect(errors).toEqual([]);
  } finally {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  }
}, 300_000);
