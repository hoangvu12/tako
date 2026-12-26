import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../apps/server/voice/stand-in/deepgram.ts";
import { startDictationStandIn } from "../apps/server/voice/stand-in/dictation.ts";
import { startGeminiStandIn } from "../apps/server/voice/stand-in/gemini.ts";
import { startOpenAiStandIn } from "../apps/server/voice/stand-in/openai.ts";
import { startXaiStandIn } from "../apps/server/voice/stand-in/xai.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-rows-fit-shots" },
  width: { type: "string", default: "1706" },
  "run-before-page": { type: "string" },
} });
const shots = resolve(flags.out);
const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: 1010, deviceScaleFactor: 1.5, mobile: false };
const LANGUAGES = ["en", "de", "ru", "uk", "vi"];
const LONGEST_MODEL_ID = "gemini-robotics-er-2-streaming-preview";
const THREE_WORDS = ["Nova", "Quill", "Brightwater"];
const AS_SAVED = { callService: "deepgram", dictationService: "deepgram", words: [], models: { deepgram: { answering: null, hearing: null }, gemini: { answering: null } } };
const VOICE_PAGE = "voice page, every setting acts";

interface State { name: string; service?: "deepgram" | "gemini"; saved?: object; typedIntoTheWordsBox?: string; listUnread?: true; rowsStayAsIn?: string }
const STATES: readonly State[] = [
  { name: VOICE_PAGE },
  { name: "voice page, the pause has no effect", saved: { callService: "xai" }, rowsStayAsIn: VOICE_PAGE },
  { name: "voice page, the words have no effect on calls", saved: { callService: "openai" }, rowsStayAsIn: VOICE_PAGE },
  { name: "voice page, the words have no effect on either", saved: { callService: "openai", models: { deepgram: { hearing: "nova-2-general" } } }, rowsStayAsIn: VOICE_PAGE },
  { name: "voice page, three words", saved: { words: THREE_WORDS }, rowsStayAsIn: VOICE_PAGE },
  { name: "voice page, words box open", saved: { words: THREE_WORDS }, typedIntoTheWordsBox: "" },
  { name: "voice page, a word over fifty letters", saved: { words: THREE_WORDS }, typedIntoTheWordsBox: "x".repeat(51) },
  { name: "voice page, a hundred words and one more", saved: { words: Array.from({ length: 100 }, (_, at) => `place ${at + 1}`) }, typedIntoTheWordsBox: "one more" },
  { name: "deepgram page", service: "deepgram" },
  { name: "deepgram page, both saved models no longer offered", service: "deepgram", saved: { models: { deepgram: { answering: "gpt-5.4", hearing: "nova-1" } } }, rowsStayAsIn: "deepgram page" },
  { name: "gemini page", service: "gemini" },
  { name: "gemini page, the longest model name no longer offered", service: "gemini", saved: { models: { gemini: { answering: LONGEST_MODEL_ID } } }, rowsStayAsIn: "gemini page" },
  { name: "gemini page, list not read", service: "gemini", saved: { models: { gemini: { answering: "gemini-4-live" } } }, listUnread: true, rowsStayAsIn: "gemini page" },
];

interface Seen {
  places: Record<string, number[]>;
  secondLines: Array<{ says: string; lines: number; cut: boolean; onHover: string | null }>;
  moved?: Array<{ what: string; px: number }>;
}
const SEEN = `(() => {
  const shown = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length && !el.closest('[role="listbox"]'));
  const place = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((edge) => Math.round(edge * 100) / 100); };
  const places = {};
  for (const [kind, selector] of [["row", "[data-setting-row]"], ["heading", "[data-settings-group-head]"], ["service row", "[data-voice-service], [data-voice-add]"], ["button", ".ui-button:not([data-voice-models-again])"]]) {
    shown(selector).forEach((el, at) => { places[kind + " " + (at + 1)] = place(el); });
  }
  for (const select of shown("[data-settings-select]")) places["select " + select.getAttribute("data-settings-select")] = place(select);
  const secondLines = shown("[data-setting-row] [data-row-hint]").map((hint) => {
    const text = [...hint.querySelectorAll("span")].at(-1) ?? hint;
    return { says: text.textContent, lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)), cut: text.scrollHeight > text.clientHeight, onHover: text.getAttribute("title") };
  });
  return { places, secondLines };
})()`;

const deepgram = await startDeepgramStandIn(), gemini = await startGeminiStandIn(), openAi = await startOpenAiStandIn(), xai = await startXaiStandIn(), dictation = await startDictationStandIn();
const closers: Array<() => Promise<void>> = [deepgram.stop, gemini.stop, openAi.stop, xai.stop, dictation.stop];
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));
const fixture = await launchVerificationServer({ ...process.env, ...deepgram.env, ...gemini.env, ...openAi.env, ...xai.env, TAKO_DICTATION_API: dictation.url });
const wrong: string[] = [];
const seenIn: Record<string, Record<string, Seen>> = {};

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("POST", "/api/bots", { name: "Nova", greeting: false });
  const good = STAND_IN_KEYS.good;
  for (const key of [{ tts: { deepgramKey: good } }, { tts: { geminiKey: good } }, { openai: { key: good } }, { xai: { key: good } }]) await api("PUT", "/api/config", key);
  const preview = await mountPreview(fixture, { entry: "/scripts/testing/voice-choose-preview.tsx", route: "/__voice-real.html", title: "Voice", logLevel: "warn", hmr: false, extraRoutes: [] });
  closers.push(preview.close);
  mkdirSync(shots, { recursive: true });
  // Chrome 131 on Linux refuses to start as root with its sandbox on
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-rows-fit-chrome-"));
  const page = await openHeadlessChrome(profile, process.getuid?.() === 0 ? ["--no-sandbox"] : []);
  try {
    await page.send("Emulation.setDeviceMetricsOverride", WINDOW);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await page.send("Page.enable");
    if (flags["run-before-page"]) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(flags["run-before-page"], "utf8") });
    const point = async (selector: string) => {
      const at = JSON.parse(await page.evaluate(`JSON.stringify((() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })())`));
      if (!at) throw new Error(`nothing to point at: ${selector}`);
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
      }
      await delay(700);
    };
    const open = async (language: string, service: State["service"]) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?view=settings&bot=Nova&skin=grok-dark&answers=server` });
      await page.until(`document.documentElement.lang === ${JSON.stringify(language)} && Boolean(document.querySelector("[data-preview-ready]") && document.querySelector('[data-settings-select="voice-pause"]'))`, 90_000);
      await delay(900);
      if (!service) return;
      await point(`[data-voice-service="${service}"]`);
      await page.until(`Boolean(document.querySelector('[data-voice-page="${service}"]') && document.querySelector('[data-settings-select="voice-model-answering"]'))`, 30_000);
      await delay(900);
    };

    for (const language of LANGUAGES) {
      await api("PATCH", "/api/config", { language });
      const seen: Record<string, Seen> = seenIn[language] = {};
      for (const state of STATES) {
        await api("PATCH", "/api/voice/settings", AS_SAVED);
        if (state.saved) await api("PATCH", "/api/voice/settings", state.saved);
        gemini.answerGoodKeyWith(state.listUnread ? 401 : null);
        await open(language, state.service);
        if (state.typedIntoTheWordsBox !== undefined) {
          await point("[data-voice-words-edit]");
          if (state.typedIntoTheWordsBox) await page.send("Input.insertText", { text: state.typedIntoTheWordsBox });
          await delay(400);
        }
        const now: Seen = seen[state.name] = JSON.parse(await page.evaluate(`JSON.stringify(${SEEN})`));
        writeFileSync(join(shots, `${language}-${state.name.replace(/[^a-z]+/g, "-")}.png`), await page.capture());
        for (const { says, lines, cut, onHover } of now.secondLines) {
          if (narrow && cut) wrong.push(`${language}, ${state.name}: "${says}" is cut at ${flags.width} px`);
          if (!narrow && lines !== 1) wrong.push(`${language}, ${state.name}: "${says}" takes ${lines} lines`);
          if (!narrow && cut && onHover !== says) wrong.push(`${language}, ${state.name}: "${says}" is cut and hover shows ${JSON.stringify(onHover)}`);
        }
        if (!state.rowsStayAsIn) continue;
        now.moved = Object.entries(seen[state.rowsStayAsIn]!.places).flatMap(([what, was]) => {
          const is = now.places[what];
          if (!is) return [];
          const px = Math.max(...(what.startsWith("select ") ? [1, 2, 3] : [0, 1, 2, 3]).map((edge) => Math.abs(is[edge]! - was[edge]!)));
          return px < 0.01 ? [] : [{ what, px }];
        });
        if (!narrow) for (const { what, px } of now.moved) wrong.push(`${language}, from "${state.rowsStayAsIn}" to "${state.name}": ${what} moved ${px} px`);
      }
    }
  } finally {
    await page.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const tried = join(fixture.info.dataDir, "outside-addresses-tried.log");
  const outsideAddressesTried = existsSync(tried) ? [...new Set(readFileSync(tried, "utf8").trim().split("\n"))] : [];
  if (outsideAddressesTried.length) wrong.push(`the server tried to reach ${outsideAddressesTried.join(", ")}`);
  writeFileSync(join(shots, "report.json"), `${JSON.stringify({ width: Number(flags.width), seenIn, outsideAddressesTried, wrong }, null, 2)}\n`);
  console.log(JSON.stringify({ wrong }, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  for (const close of closers) await close().catch(() => {});
  await fixture.close();
}
