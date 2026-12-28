import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { launchLinkedServers } from "../apps/server/testing/linked-servers.ts";
import { launchRestartableServer } from "../apps/server/testing/restartable-server.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startSpeakingStandIn } from "../apps/server/voice/stand-in/speaking.ts";
import { startVoiceFilesStandIn } from "../apps/server/voice/stand-in/voice-files.ts";
import type { CallVoiceOnDevice } from "../packages/shared/voice-presets.ts";
import type { VoicesInUse } from "../packages/shared/wire.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: { out: { type: "string", default: "voice-samples-shots" }, "windows-look": { type: "string" }, only: { type: "string", default: "." }, "voice-on-this-computer": { type: "boolean", default: false }, "voice-on-another-computer": { type: "boolean", default: false } } });
const onAnotherComputer = flags["voice-on-another-computer"], onAComputer = flags["voice-on-this-computer"] || onAnotherComputer;
const shots = resolve(flags.out);
mkdirSync(shots, { recursive: true });

const SECONDS = 6, RATE = 24_000;
const tone = Buffer.from(Int16Array.from({ length: SECONDS * RATE }, (_, at) => Math.sin(at * 330 * 2 * Math.PI / RATE) * 3_000).buffer);
const WIDTHS = {
  wide: { width: 1706, height: 1010, deviceScaleFactor: 1.5, mobile: false },
  narrow: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
} as const;
type Width = keyof typeof WIDTHS;

const standIn = await startSpeakingStandIn();
standIn.sound = [tone];
const files = await startVoiceFilesStandIn();
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL(onAComputer ? "../apps/server/testing/server-with-stand-in-voice-files.ts" : "./testing/server-on-this-computer-only.ts", import.meta.url));
const closers: Array<() => unknown> = [() => standIn.stop(), () => files.stop()];
const wrong: string[] = [];
const expectSame = (what: string, got: unknown, wanted: unknown) => {
  const same = isDeepStrictEqual(got, wanted);
  console.log(`${same ? "ok" : "WRONG"}: ${what}${same ? "" : `: ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`}`);
  if (!same) wrong.push(what);
};

try {
  const env = { ...standIn.env, ...files.env, TAKO_NO_TEST_BOTS: "1", TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good, TAKO_GEMINI_API_KEY: STAND_IN_KEYS.good };
  const linked = onAnotherComputer ? await launchLinkedServers(["Studio PC", "Workshop PC"], { env }) : undefined;
  const fixture = linked?.servers[0] ?? await launchRestartableServer({ env });
  closers.unshift(() => (linked ?? fixture).close());
  const api = fixtureApi(fixture.url, { headers: { origin: fixture.url } });
  await api("PATCH", "/api/config", { language: "en" });
  if (linked) await api("PUT", "/api/home", { home: linked.servers[0]!.id });
  const botsComputer = linked?.servers[1] ?? fixture;
  const { bot } = await fixtureApi(botsComputer.url, { headers: { origin: botsComputer.url } })("POST", "/api/bots", { name: "Nova", greeting: false });
  for (let tries = 0; !(await api("GET", "/api/bots?messages=0")).bots.some(({ id }: { id: string }) => id === bot.id); tries += 1) {
    if (tries === 90) throw new Error("the bot did not show on the person's computer");
    await delay(500);
  }
  await api("PATCH", `/api/bots/${bot.id}`, { color: "pink", voiceSpeed: "1.25" });
  const use = (id: string) => api("PUT", "/api/voice/presets/in-use", { id });
  const preview = await mountPreview({ info: { url: fixture.url } }, { entry: "/scripts/testing/voice-samples-preview.tsx", route: "/__voice-samples.html", title: "Voices", logLevel: "warn", hmr: false });
  const phone = await mountPreview({ info: { url: fixture.url } }, { entry: "/scripts/testing/voice-samples-phone.tsx", route: "/__voice-samples-phone.html", title: "Voices", viewport: "width=device-width, initial-scale=1, viewport-fit=cover", logLevel: "warn", hmr: false });
  closers.unshift(() => Promise.all([preview.close(), phone.close()]));

  const page = await openHeadlessChrome(mkdtempSync(join(tmpdir(), "tako-voice-samples-chrome-")), process.getuid?.() === 0 ? ["--no-sandbox"] : []);
  closers.unshift(() => page.close());
  await page.send("Page.enable");
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  if (flags["windows-look"]) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!location.pathname.includes("phone")) {${readFileSync(flags["windows-look"], "utf8")}}` });

  const HALF_A_SECOND_LASTS_FOR_A_PICTURE = "const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { this.playbackRate = 0.07; return play.call(this); };";
  if (onAComputer) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: HALF_A_SECOND_LASTS_FOR_A_PICTURE });

  const open = async (view: "bot" | "call", width: Width, ready: string) => {
    await page.send("Emulation.setDeviceMetricsOverride", WIDTHS[width]);
    await page.send("Page.navigate", { url: "about:blank" });
    await page.send("Page.navigate", { url: width === "phone" ? phone.previewUrl : `${preview.previewUrl}?view=${view}&bot=${bot.id}` });
    if (width === "phone") await openOnThePhone(view);
    await page.until(`Boolean(document.querySelector(${JSON.stringify(ready)}))`, 90_000);
    await delay(900);
  };
  const press = async (selector: string) => {
    const at = await page.evaluate(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.getClientRects().length); if (!el) return null; el.scrollIntoView({ block: "nearest" }); const box = el.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
    if (!at) throw new Error(`nothing to press: ${selector}`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
    await delay(300);
  };
  const openOnThePhone = async (view: "bot" | "call") => {
    await page.until(`Boolean([...document.querySelectorAll("[data-home-scroll] button.mobile-row")].find((row) => row.innerText.trim().startsWith("Nova")))`, 90_000);
    await delay(900);
    await page.evaluate(`[...document.querySelectorAll("[data-home-scroll] button.mobile-row")].find((row) => row.innerText.trim().startsWith("Nova")).click()`);
    await page.until(`Boolean(document.querySelector("[data-mobile-chat] [data-call-button]"))`, 30_000);
    await delay(900);
    if (view === "bot") await press(`[data-mobile-chat] button[aria-label*="Nova"]`);
    else await page.evaluate(`window.openStandInCall(${JSON.stringify({ botId: bot.id, threadId: bot.threadId })}).show({ callId: "shown", ${onAComputer ? `phase: "your-turn", picksFrom: "kokoro"` : `phase: "quiet", service: "deepgram", picksFrom: "deepgram"`}, startedAt: Date.now() })`);
  };
  const save = async (name: string) => {
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 400 });
    await delay(250);
    writeFileSync(join(shots, `${name}.png`), await page.capture());
  };
  const CALL_SETTINGS = 'button[aria-label="Call settings"]', HEAR_IT = "[data-voice-hear]", hearOf = (voice: string) => `[data-voice="${voice}"] button[aria-label^="Hear"]`;
  const plays = (selector: string) => page.until(`document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-pressed") === "true"`, 20_000);
  const waits = (selector: string) => page.until(`document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-busy") === "true"`, 5_000);
  const failed = () => page.until(`document.body.innerText.includes("Didn't play")`, 20_000);
  const heights = () => page.evaluate(`[...document.querySelectorAll('[data-panel-row="voice"], [data-voice-panel], [data-call-gear]')].map((el) => { const { top, height } = el.getBoundingClientRect(); return [top, height]; })`);
  const buttonsMissing = () => page.evaluate(`[...document.querySelectorAll("[data-voice]")].filter((voice) => !voice.querySelector('button[aria-label^="Hear"]')).length`);

  let written = false;
  const messagesInTheChat = async (): Promise<unknown[]> => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=20`)).messages;
  const writeInTheChat = async () => {
    if (written) return;
    written = true;
    for (const [at, text] of ["Did the nightly build finish?", "Which tests took the longest?"].entries()) {
      await api("POST", `/api/bots/${bot.id}/messages`, { text, sendId: randomUUID() });
      for (let tries = 0; (await messagesInTheChat()).length < 2 * (at + 1); tries += 1) {
        if (tries === 60) throw new Error("the stand-in engine did not answer");
        await delay(500);
      }
    }
  };

  const callVoice = (method: "GET" | "POST"): Promise<CallVoiceOnDevice> => api(method, `/api/threads/${bot.threadId}/call-voice`);
  const samplesOffered = () => page.evaluate(`document.querySelectorAll('[data-voice-hear], button[aria-label^="Hear"]').length`);
  const sentence = () => page.evaluate(`document.querySelector('[data-panel-row="voice"]').innerText`);
  const saysWhere = onAnotherComputer ? "A voice on Workshop PC." : "A voice on this computer.";
  const picturesOfTheVoiceOnAComputer = async (files: "without-files" | "with-files") => {
    for (const width of ["wide", "narrow", "phone"] as const) {
      const name = `${onAnotherComputer ? "61-on-another-computer" : "60-on-this-computer"}-${files}`, isThere = files === "with-files";
      await open("bot", width, '[data-panel-tabs] [data-tab="advanced"]');
      await press('[data-panel-tabs] [data-tab="advanced"]');
      await page.until(`Boolean(document.querySelector("[data-voice-open]"))`, 20_000);
      await delay(1_200);
      await save(`${name}-tab-${width}`);
      if (width !== "phone") expectSame(`${name} ${width}: the sentence under Voice`, String(await sentence()).includes(isThere ? `${saysWhere} Press play to hear it.` : saysWhere) && String(await sentence()).includes("Press play") === isThere, true);
      await press("[data-voice-open]");
      await save(`${name}-list-${width}`);
      expectSame(`${name} ${width}: play buttons are offered`, Number(await samplesOffered()) > 0, isThere);
      if (isThere) {
        await press('[data-voice]:nth-child(2) button[aria-label^="Hear"]');
        await plays('[data-voice]:nth-child(2) button[aria-label^="Hear"]');
        await save(`${name}-playing-${width}`);
      }
      await open("call", width, CALL_SETTINGS);
      await delay(1_500);
      await press(CALL_SETTINGS);
      await page.until(`Boolean(document.querySelector("[data-voice-grid]"))`, 20_000);
      await delay(1_200);
      await save(`${name}-call-${width}`);
      expectSame(`${name} ${width}: play buttons are offered in the call settings`, Number(await samplesOffered()) > 0, isThere);
    }
  };
  const voiceOnAComputer = async () => {
    await use("computer");
    await picturesOfTheVoiceOnAComputer("without-files");
    expectSame("looking at the voices downloaded nothing", files.asked, []);
    await open("bot", "wide", '[data-panel-tabs] [data-tab="advanced"]');
    await press('[data-panel-tabs] [data-tab="advanced"]');
    await page.until(`Boolean(document.querySelector("[data-voice-open]"))`, 20_000);
    expectSame("no play button before the download", await samplesOffered(), 0);
    await callVoice("POST");
    await page.until(`Boolean(document.querySelector("${HEAR_IT}"))`, 60_000);
    expectSame("the play button appears by itself when the download ends", await samplesOffered(), 1);
    await picturesOfTheVoiceOnAComputer("with-files");
  };

  const voicesOfTheServices = async () => {
    await use("deepgram");
    const [first, second, third] = ((await api("GET", "/api/voice/presets/in-use/voices")).inUse as VoicesInUse).voices.map(({ id }) => id) as [string, string, string];
    for (const width of (["wide", "phone"] as const).filter((one) => new RegExp(flags.only).test(`bot-${one}`))) {
      const showsBot = async () => {
        await open("bot", width, '[data-panel-tabs] [data-tab="advanced"]');
        await press('[data-panel-tabs] [data-tab="advanced"]');
        await page.until(`Boolean(document.querySelector("${HEAR_IT}"))`, 20_000);
        await delay(500);
      };
      const before = standIn.asked.length;
      await showsBot();
      await save(`44-bot-tab-deepgram-${width}`);
      const still = await heights();
      await press("[data-voice-open]");
      await save(`49-bot-tab-voices-open-${width}`);
      expectSame(`${width}: every Deepgram voice in the bot's list has a play button`, await buttonsMissing(), 0);
      expectSame(`${width}: opening the tab and its list asked the service nothing`, standIn.asked.length - before, 0);
      await press("[data-voice-open]");

      standIn.firstSoundAfterMs = 60_000;
      await api("PATCH", `/api/bots/${bot.id}`, { voices: { deepgram: width === "wide" ? second : third } });
      await showsBot();
      await press(HEAR_IT);
      await waits(HEAR_IT);
      await save(`44-bot-tab-hear-it-waiting-${width}`);
      expectSame(`${width}: waiting moves nothing in the bot's tab`, await heights(), still);
      standIn.firstSoundAfterMs = 0;
      standIn.tooManyAtOnce = true;
      await showsBot();
      await press(HEAR_IT);
      await failed();
      await save(`44-bot-tab-hear-it-failed-${width}`);
      expectSame(`${width}: a failure moves nothing in the bot's tab`, await heights(), still);
      standIn.tooManyAtOnce = false;
      const asked = standIn.asked.length;
      await press(HEAR_IT);
      await plays(HEAR_IT);
      await press(HEAR_IT);
      await press(HEAR_IT);
      await plays(HEAR_IT);
      expectSame(`${width}: played twice, asked once`, standIn.asked.length - asked, 1);
      await api("PATCH", `/api/bots/${bot.id}`, { voices: { deepgram: first } });
    }

    const lineWidths = () => page.evaluate(`[...new Set([...document.querySelectorAll("[data-voice] [role=radio]")].map((voice) => Math.round(voice.lastElementChild.getBoundingClientRect().width)))].length`);
    const callClocks = () => page.evaluate(`document.querySelectorAll("[data-call-clock]").length`);
    for (const [preset, width, chat, name] of [["gemini", "wide", "empty", "50-call-gear-gemini-wide-empty-chat"], ["gemini", "wide", "messages", "50-call-gear-gemini-wide"], ["deepgram", "wide", "messages", "50-call-gear-deepgram-wide"], ["deepgram", "phone", "messages", "p08-call-gear-deepgram-phone"]] as const) {
      if (!new RegExp(flags.only).test(`call-${width}`)) continue;
      if (chat === "messages") await writeInTheChat();
      await use(preset);
      await api("PATCH", `/api/bots/${bot.id}`, { voiceSpeed: preset === "gemini" ? "1" : "1.25" });
      const { voices } = (await api("GET", "/api/voice/presets/in-use/voices")).inUse as VoicesInUse;
      const [, , playing, waiting, failing] = voices.map(({ id }) => id) as string[];
      await open("call", width, CALL_SETTINGS);
      await delay(1_500);
      await press(CALL_SETTINGS);
      await page.until(`Boolean(document.querySelector("[data-voice-grid]"))`, 20_000).catch(async (error: unknown) => {
        await save(`${name}-not-open`);
        throw error;
      });
      await delay(500);
      const still = await heights();
      await save(name);
      expectSame(`${name}: every voice has a play button`, await buttonsMissing(), 0);
      expectSame(`${name}: the picked voice has as much room for its line as the others`, await lineWidths(), 1);
      expectSame(`${name}: the bar shows no time`, await callClocks(), 0);
      await press(hearOf(playing!));
      await plays(hearOf(playing!));
      await save(`${name}-playing`);
      standIn.tooManyAtOnce = true;
      await press(hearOf(failing!));
      await failed();
      await save(`${name}-failed`);
      expectSame(`${name}: a failure moves nothing`, await heights(), still);
      standIn.tooManyAtOnce = false;
      standIn.firstSoundAfterMs = 60_000;
      await press(hearOf(waiting!));
      await waits(hearOf(waiting!));
      await save(`${name}-waiting`);
      standIn.firstSoundAfterMs = 0;
    }
  };

  await (onAComputer ? voiceOnAComputer() : voicesOfTheServices());
} finally {
  for (const close of closers) await close();
}
console.log(wrong.length ? `${wrong.length} wrong` : "all as wanted");
process.exit(wrong.length ? 1 : 0);
