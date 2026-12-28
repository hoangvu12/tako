import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { VoiceParts, VoicePresets, WirePreset } from "../packages/shared/voice-presets.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startDictationStandIn } from "../apps/server/voice/stand-in/dictation.ts";
import { startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "../apps/server/testing/claude-on-calls.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-part-list-shots" },
  language: { type: "string", default: "en" },
  width: { type: "string", default: "1706" }, height: { type: "string", default: "1010" },
  "sixty-models": { type: "boolean", default: false },
  "run-before-page": { type: "string" },
} });
const shots = resolve(flags.out);
const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: Number(flags.height), deviceScaleFactor: 1.5, mobile: false };
const report: Record<string, unknown> = {};
const wrong: string[] = [];
const closers: Array<() => Promise<void>> = [];

const elevenLabs = await startElevenLabsStandIn(), dictation = await startDictationStandIn();
closers.push(elevenLabs.stop, dictation.stop);
const savedKeyCheck = createServer((req, res) => {
  void fetch(`${elevenLabs.env.TAKO_ELEVENLABS_CALLS_API}${req.url}`, { headers: { "xi-api-key": String(req.headers["xi-api-key"]) } })
    .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
});
await new Promise<void>((listening) => savedKeyCheck.listen(0, "127.0.0.1", listening));
closers.push(() => new Promise((closed) => { savedKeyCheck.closeAllConnections(); savedKeyCheck.close(() => closed()); }));
const deepgramKeyCheck = createServer((req, res) => { res.writeHead(req.url === "/v1/auth/token" ? 200 : 404, { "content-type": "application/json" }); res.end("{}"); });
await new Promise<void>((listening) => deepgramKeyCheck.listen(0, "127.0.0.1", listening));
closers.push(() => new Promise((closed) => { deepgramKeyCheck.closeAllConnections(); deepgramKeyCheck.close(() => closed()); }));
const SIXTY = Array.from({ length: 60 }, (_, at) => ({ name: at ? `trial-${at + 1}` : "general", canonical_name: at ? `nova-3-trial-${at + 1}` : "nova-3-general", architecture: "nova-3", languages: ["en"], batch: true, streaming: true }));
const hearing = createServer((req, res) => {
  if (flags["sixty-models"] && req.url === "/deepgram/models") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ stt: SIXTY, tts: [] })); return; }
  void fetch(`${dictation.url}${req.url}`, { headers: { authorization: String(req.headers.authorization ?? "") } })
    .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
});
await new Promise<void>((listening) => hearing.listen(0, "127.0.0.1", listening));
closers.push(() => new Promise((closed) => { hearing.closeAllConnections(); hearing.close(() => closed()); }));
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));
const fixture = await launchVerificationServer({
  ...process.env, ...CLAUDE_THAT_USES_A_CALLS_FUNCTIONS, ...elevenLabs.env, TAKO_DICTATION_API: `http://127.0.0.1:${(hearing.address() as AddressInfo).port}`, TAKO_DEEPGRAM_API: `http://127.0.0.1:${(deepgramKeyCheck.address() as AddressInfo).port}/v1`,
  TAKO_DEEPGRAM_AGENT_URL: `ws://127.0.0.1:${(deepgramKeyCheck.address() as AddressInfo).port}/v1/agent/converse`,
  TAKO_ELEVENLABS_API: `http://127.0.0.1:${(savedKeyCheck.address() as AddressInfo).port}`,
});

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("PATCH", "/api/config", { language: flags.language });
  await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good, deepgramKey: STAND_IN_KEYS.good } });
  const own: WirePreset = await api("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } } });
  const offers: VoiceParts = await api("GET", "/api/voice/parts");
  report.offers = offers;
  const ALL_ELEVENLABS = { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } };
  const whole: WirePreset = await api("POST", "/api/voice/presets", { name: "All ElevenLabs", parts: ALL_ELEVENLABS });
  const taking: WirePreset = await api("POST", "/api/voice/presets", { name: "Takes my calls", parts: ALL_ELEVENLABS });
  const savedNow = async (id = own.id) => ((await api("GET", "/api/voice/presets")) as VoicePresets).own.find((one) => one.id === id)!.parts;

  const preview = await mountPreview(fixture, {
    entry: "/scripts/testing/voice-preset-preview.tsx", route: "/__voice-part-list.html", title: "Voice", logLevel: "warn", hmr: false,
    extraRoutes: [{ path: "/__voice/settings", handler: async (_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify((await api("GET", "/api/config")).voice)); } }],
  });
  closers.push(preview.close);
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-part-list-chrome-"));
  // Chrome 131 on Linux refuses to start as root with its sandbox on
  const page = await openHeadlessChrome(profile, process.getuid?.() === 0 ? ["--no-sandbox"] : []);
  try {
    await page.send("Emulation.setDeviceMetricsOverride", WINDOW);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await page.send("Page.enable");
    if (flags["run-before-page"]) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(flags["run-before-page"], "utf8") });
    const errors: string[] = [];
    page.on("Runtime.exceptionThrown", (params) => {
      const said: string = params.exceptionDetails?.exception?.description?.split("\n")[0] ?? params.exceptionDetails?.text ?? "error";
      if (!said.includes(NO_HOT_RELOAD_IN_A_PREVIEW)) errors.push(said);
    });
    await page.send("Runtime.enable");

    const open = async (id = own.id) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?skin=grok-dark&language=${flags.language}&preset=${id}` });
      await page.until(`Boolean(document.querySelector("[data-preview-ready]") && document.querySelector("[data-voice-part-list]"))`, 90_000);
      await delay(1200);
    };
    const press = async (selector: string) => {
      const pressed = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
      if (!pressed) throw new Error(`nothing to press: ${selector}`);
      await delay(700);
    };
    const key = async (name: string) => {
      const code = name === " " ? "Space" : name;
      const windowsVirtualKeyCode = ({ ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27, End: 35, Home: 36 } as Record<string, number>)[name];
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode });
      await delay(350);
    };
    const row = (id: string) => `[data-voice-part-list-row=${JSON.stringify(id)}]`;
    const SEEN = `JSON.stringify((() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
      const list = document.querySelector("[data-voice-part-list-open]:not([data-closed])");
      const rows = list ? [...list.querySelectorAll("[data-voice-part-list-row]")] : [];
      const said = list ? [...list.querySelectorAll("*")].filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) : [];
      return {
        parts: [...document.querySelectorAll("[data-voice-part]")].map((part) => part.textContent),
        pills: [...document.querySelectorAll("[data-voice-part-list]")].map((pill) => pill.textContent),
        warnings: [...document.querySelectorAll("[data-voice-part]")].map((part) => part.querySelector('[role="alert"]')?.textContent ?? null),
        list: list && { ...box(list), scrolls: list.scrollHeight > list.clientHeight },
        rows: rows.map((el) => ({ id: el.dataset.voicePartListRow, says: el.textContent, picked: el.getAttribute("aria-selected") === "true", highlighted: el.hasAttribute("data-highlighted"), ...box(el) })),
        sizesEndAt: [...new Set([...(list?.querySelectorAll("[data-voice-part-list-size]") ?? [])].map((el) => box(el).right))],
        endsAt: [...new Set(rows.map((el) => box(el.children[el.children.length - (el.getAttribute("aria-selected") === "true" ? 2 : 1)]).right))],
        cut: said.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.trim().slice(0, 90)),
        outside: list ? box(list).left < 0 || box(list).right > innerWidth || box(list).bottom > Math.min(innerHeight, document.querySelector('[role="dialog"]')?.getBoundingClientRect().bottom ?? innerHeight) : false,
        sidebarButtonAt: Math.round(document.querySelector("button")?.getBoundingClientRect().left ?? -1),
        sideways: document.documentElement.scrollWidth > innerWidth,
        focusIn: document.activeElement?.getAttribute("role") ?? document.activeElement?.tagName,
      };
    })())`;
    const save = async (name: string) => {
      const seen = JSON.parse(await page.evaluate(SEEN));
      report[name] = seen;
      writeFileSync(join(shots, `${name}.png`), await page.capture());
      console.log(join(shots, `${name}.png`));
      if (seen.sideways) wrong.push(`${name}: the page scrolls sideways`);
      if (seen.outside) wrong.push(`${name}: the list leaves the window or the Settings window`);
      if (seen.sizesEndAt.length > 1) wrong.push(`${name}: the sizes end at ${seen.sizesEndAt.join(", ")}, not in one column`);
      return seen;
    };

    if (flags["sixty-models"]) {
      await open();
      await press('[data-voice-part-list="hears"]');
      await press(row("deepgram"));
      await delay(900);
      const many = await save("36-hears-service-with-60-models");
      const listed = many.rows.filter(({ id }: { id: string }) => id.startsWith("deepgram/"));
      if (listed.length !== 60 || !many.list.scrolls) wrong.push(`with 60 models Deepgram opened to ${listed.length}, and the list ${many.list.scrolls ? "scrolls" : "does not scroll"}`);
      await key("End");
      const highlighted = `document.querySelector("[data-voice-part-list-row][data-highlighted]")?.dataset.voicePartListRow`;
      for (let up = 0; up < offers.hears.length && await page.evaluate(highlighted) !== listed.at(-1).id; up++) await key("ArrowUp");
      const low = await save("36-hears-service-with-60-models-at-the-last-one");
      const at = low.rows.find(({ highlighted }: { highlighted: boolean }) => highlighted);
      if (!at || at.top < low.list.top || at.bottom > low.list.bottom) wrong.push(`the row reached by keyboard (${at?.id}) is not inside the list's box`);
      if (at?.id !== listed.at(-1).id) wrong.push(`End and the arrows reached ${at?.id}, not the 60th model ${listed.at(-1).id}`);
      await key("Enter");
      await delay(900);
      const parts = await savedNow();
      if ("live" in parts || `deepgram/${parts.hears.model}` !== listed.at(-1).id) wrong.push(`after picking the 60th model the server holds ${JSON.stringify(parts)}`);
      await save("36-hears-after-picking-the-60th-model");
    } else {
    await open();
    await save("29-own-preset-with-the-two-lists");
    await press('[data-voice-part-list="hears"]');
    const hears = await save("04-hears-list-open");
    const offered = offers.hears.flatMap((offer) => (offer.from === "local" ? offer.models.map(({ id }) => `local/${id}`) : [offer.from]));
    if (JSON.stringify(hears.rows.map(({ id }: { id: string }) => id)) !== JSON.stringify(offered)) wrong.push(`the Hears list shows ${JSON.stringify(hears.rows.map(({ id }: { id: string }) => id))}, the server offers ${JSON.stringify(offered)}`);
    if (hears.rows.filter(({ picked }: { picked: boolean }) => picked).length !== 1) wrong.push("the Hears list does not mark exactly one row as picked");

    await press(row("deepgram"));
    await delay(900);
    const opened = await save("36-hears-service-opened-to-its-models");
    const itsModels = opened.rows.filter(({ id }: { id: string; says: string }) => id.startsWith("deepgram/"));
    if (itsModels.length < 2) wrong.push(`Deepgram opened to ${itsModels.length} models`);
    const usual = (part: "hears" | "speaks", from: string) => `${from}/${offers[part].find((offer) => offer.from === from)!.recommended.id}`;
    const another = itsModels.find(({ id }: { id: string }) => id !== usual("hears", "deepgram"));
    if (another) {
      await press(row(another.id));
      await delay(900);
      const parts = await savedNow();
      if ("live" in parts || parts.hears.from !== "deepgram" || `deepgram/${parts.hears.model}` !== another.id) wrong.push(`after picking ${another.id} the server holds ${JSON.stringify(parts)}`);
      const after = await save("36-hears-after-picking-another-model");
      if (after.pills[0] !== another.says) wrong.push(`after the pick the Hears row says "${after.parts[0]}"`);
    }

    await press('[data-voice-part-list="speaks"]');
    await save("11-speaks-list-open");
    await press(row("elevenlabs"));
    const voices = await save("37-speaks-service-opened-first");
    const otherVoice = voices.rows.find(({ id }: { id: string }) => id.startsWith("elevenlabs/") && id !== usual("speaks", "elevenlabs"));
    if (!otherVoice) wrong.push("ElevenLabs opened to no second model");
    else {
      await press(row(otherVoice.id));
      await delay(900);
      const parts = await savedNow();
      if ("live" in parts || `elevenlabs/${parts.speaks.model}` !== otherVoice.id) wrong.push(`after picking ${otherVoice.id} the server holds ${JSON.stringify(parts)}`);
      await press('[data-voice-part-list="speaks"]');
      await press(row("elevenlabs"));
      const again = await save("37-speaks-service-opened-to-its-models");
      if (again.rows.filter(({ picked }: { picked: boolean }) => picked).map(({ id }: { id: string }) => id).join() !== otherVoice.id) wrong.push(`with ${otherVoice.id} picked the open list marks ${JSON.stringify(again.rows.filter(({ picked }: { picked: boolean }) => picked))}`);
      await key("Escape");
    }

    await page.evaluate(`document.querySelector('[data-voice-part-list="hears"]').focus()`);
    await key("ArrowDown");
    await key("Home");
    const byKeyboard = await save("04-hears-list-by-keyboard");
    if (byKeyboard.focusIn !== "tree" || !byKeyboard.rows[0]?.highlighted) wrong.push(`opened by keyboard, focus is in "${byKeyboard.focusIn}" and the first row is ${byKeyboard.rows[0]?.highlighted ? "" : "not "}highlighted`);
    await key("Enter");
    await delay(900);
    const keyed = await savedNow();
    if ("live" in keyed || keyed.hears.from !== "local") wrong.push(`after Home and Enter the server holds ${JSON.stringify(keyed)}`);
    const closed = JSON.parse(await page.evaluate(SEEN));
    if (closed.list || closed.focusIn !== "BUTTON") wrong.push(`after a pick by keyboard the list is ${closed.list ? "open" : "closed"} and focus is in "${closed.focusIn}"`);
    await save("29-own-preset-after-the-picks");

    await open(whole.id);
    const before = await save("35-own-preset-thinking-with-the-service");
    await press('[data-voice-part-list="hears"]');
    await press(row(`local/${offers.hears.find(({ from }) => from === "local")!.recommended.id}`));
    await delay(1200);
    const switched = await save("72-thinks-switched-when-hears-left-the-service");
    const held = await savedNow(whole.id);
    if ("live" in held || held.thinks.by !== "tako" || held.hears.from !== "local") wrong.push(`after Hears left ElevenLabs the server holds ${JSON.stringify(held)}`);
    if (switched.parts[1] === before.parts[1]) wrong.push(`after Hears left ElevenLabs the Thinks row still says "${switched.parts[1]}"`);

    await api("PUT", "/api/voice/presets/in-use", { id: taking.id });
    await open(taking.id);
    const inUse = await save("29-preset-in-use-before-a-pick");
    await press('[data-voice-part-list="hears"]');
    await press(row(`local/${offers.hears.find(({ from }) => from === "local")!.recommended.id}`));
    await delay(1200);
    const mixed = await save("29-preset-in-use-after-a-pick-that-mixes-services");
    const mixHeld = await savedNow(taking.id);
    if ("live" in mixHeld || mixHeld.hears.from !== "local" || mixHeld.thinks.by !== "tako") wrong.push(`after a pick on the preset in use the server holds ${JSON.stringify(mixHeld)}`);
    if (mixed.pills[0] === inUse.pills[0]) wrong.push(`after a pick on the preset in use the Hears row still says "${mixed.parts[0]}"`);
    }

    report.errors = errors;
    if (errors.length) wrong.push(`the page threw: ${errors.join(" | ")}`);
  } finally {
    await page.close();
    rmSync(profile, { recursive: true, force: true });
  }
  report.wrong = wrong;
  writeFileSync(join(shots, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ wrong }, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  for (const close of closers) await close().catch(() => {});
  await fixture.close();
}
