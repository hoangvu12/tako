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
const MIC = "[data-voice-mic]";
const TROUBLE = "[data-dictation-trouble]";
const STILL = { composer: ".composer-pill", dock: "[data-grok-inset]", chat: FIRST_LINK };
const CONTROLS = { plus: "[data-composer-plus]", ring: "[data-context-ring]", microphone: "[data-dictation-seat]", round: "[data-composer-actions] :is([data-call-button], [data-composer-send], [data-round-spacer])" };
const LINK_LEADS_TO = "https://tracker.example.net/landing?from=chat";

(enabled ? it : it.skip)("moves neither the composer nor the chat while menus, dictation and a link's card come and go", async () => {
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
    await api("PATCH", "/api/voice/settings", { dictationHears: { from: "deepgram" } });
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
      await expect.poll(() => isShown(MIC), { timeout: 60_000 }).toBe(true);
      await evaluate("document.fonts.ready.then(() => true)");
      await settled();
    };
    const keepsStill = async (name: string, act: () => Promise<unknown>, comesOrGoes: string, shown: boolean, writesTheDraft = false) => {
      await evaluate(`window.__watch(${JSON.stringify(STILL)})`);
      await act();
      await expect.poll(() => isShown(comesOrGoes), { message: name }).toBe(shown);
      await settled();
      const { places, shifts } = await evaluate("window.__watched()") as { places: Record<string, string[]>; shifts: Array<{ value: number; input: boolean; sources: string[] }> };
      const draftsOwnEnd = (shift: { sources: string[] }) => writesTheDraft && shift.sources.every((source) => source.startsWith("text in ") && source.includes("mention-editor-mirror"));
      expect(shifts.filter((shift) => !shift.input && !draftsOwnEnd(shift)), `${name}: what moved by itself`).toEqual([]);
      for (const [what, seen] of Object.entries(places)) expect(seen, `${name}: where the ${what} was`).toHaveLength(1);
    };
    const press = async (key: string, text?: string, code = key) => {
      await request("Input.dispatchKeyEvent", { type: "keyDown", key, code, ...(text ? { text, unmodifiedText: text } : { windowsVirtualKeyCode: 8 }) });
      await request("Input.dispatchKeyEvent", { type: "keyUp", key, code });
    };
    const erase = () => press("Backspace");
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

    const pressMic = () => evaluate(`document.querySelector("${MIC}").click()`);
    const take = (does: string) => evaluate(`window.dictation.take().${does}`);
    const draft = () => evaluate(`document.querySelector("textarea").value`);
    const keepsItsControls = async (name: string, act: () => Promise<unknown>, comesOrGoes: string, shown: boolean) => {
      await evaluate(`window.__watch(${JSON.stringify(CONTROLS)})`);
      await act();
      await expect.poll(() => isShown(comesOrGoes), { message: name }).toBe(shown);
      await settled();
      const { places } = await evaluate("window.__watched()") as { places: Record<string, string[]> };
      for (const [what, seen] of Object.entries(places)) {
        expect(new Set(seen.filter((place) => place !== "gone").map((place) => place.split(",")[0])).size, `${name}: where the ${what} started`).toBeLessThan(2);
      }
      return Object.fromEntries(Object.entries(places).map(([what, seen]) => [what, seen.at(-1)!.split(",")[0]]));
    };
    const dictates = async (width: string) => {
      const starting = `${MIC}[data-voice-mic="busy"]`, listening = "[data-dictation-time]", loose = "[data-dictation-loose]";
      const stays = async (name: string, act: () => Promise<unknown>, comesOrGoes: string, shown: boolean, writesTheDraft = false) => {
        await keepsStill(`${name}, ${width}`, act, comesOrGoes, shown, writesTheDraft);
        return keepsItsControls(`${name} again, ${width}`, async () => undefined, comesOrGoes, shown);
      };
      const resting = await keepsItsControls(`resting, ${width}`, async () => undefined, MIC, true);
      expect(await stays("the microphone opening", pressMic, starting, true)).toEqual({ ...resting, round: expect.any(String) });
      const heard = await stays("listening", () => take("microphoneLive()"), listening, true);
      expect(heard).toEqual({ ...resting, round: expect.any(String) });
      const pill = await evaluate(`(() => { const edges = (selector) => { const { left, right } = document.querySelector(selector).getBoundingClientRect(); return { left, right }; }; return { pill: edges(".dictation-pill"), seat: edges("${CONTROLS.microphone}") }; })()`);
      expect(pill.pill.right, `the pill ends where the microphone does, ${width}`).toBe(pill.seat.right);
      expect(pill.pill.left, `the pill grows to the left, ${width}`).toBeLessThan(pill.seat.left);
      await stays("words coming in", () => take(`words("Book", "now")`), loose, true, true);
      await stays("words settling", () => take(`words("Book now", "")`), loose, false, true);
      await stays("the last words", pressMic, starting, true);
      expect(await stays("the words done", () => take(`done("Book now")`), `${MIC}[data-voice-mic="start"]`, true, true)).toEqual(heard);
      expect(await draft()).toBe("Book now");
      await pressMic();
      await take("microphoneLive()");
      await take(`words("", "please")`);
      await stays("Esc", () => request("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }), listening, false, true);
      expect(await draft()).toBe("Book now");
      await pressMic();
      await take("microphoneLive()");
      expect(await keepsItsControls(`trouble, ${width}`, () => take(`failed("network")`), TROUBLE, true)).toEqual(heard);
      expect(await draft()).toBe("Book now");
      await evaluate(`document.querySelector("textarea").select()`);
      await erase();
      await expect.poll(() => isShown(TROUBLE)).toBe(false);
      expect(await keepsItsControls(`emptied, ${width}`, async () => undefined, "[data-composer-send]", false)).toEqual(resting);
    };
    await dictates("wide");

    await open("skin=grok");
    const link = await evaluate(`(() => { const { x, y, width, height } = document.querySelector("${FIRST_LINK}").getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
    await keepsStill("a link's card", () => moveTo(link), LINK_CARD, true);
    const card = await evaluate(`document.querySelector("${LINK_CARD}").textContent`);
    expect(card).toContain("example.com/guide");
    expect(card).not.toContain("tracker.example.net/landing");
    await keepsStill("a link's card closing", () => moveTo({ x: 880, y: 20 }), LINK_CARD, false);

    const rowHeight = () => evaluate(`document.querySelector("[data-composer-row]").getBoundingClientRect().height`);
    await open("skin=grok", 390, 700);
    const withAShortName = await rowHeight();
    await api("PATCH", `/api/bots/${starter.id}`, { name: "Research Assistant Extraordinaire" });
    await open("skin=grok", 390, 700);
    expect(await rowHeight()).toBe(withAShortName);
    await typesAndClears("on a phone");
    await dictates("on a phone");
    expect(errors).toEqual([]);
  } finally {
    await tab?.close();
    await preview?.close();
    await fixture?.close();
  }
}, 300_000);
