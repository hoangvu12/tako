import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startDictationStandIn } from "../apps/server/voice/stand-in/dictation.ts";
import { addOwnAgent, startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../apps/server/voice/stand-in/gemini.ts";
import { startOpenAiStandIn } from "../apps/server/voice/stand-in/openai.ts";
import { startXaiStandIn } from "../apps/server/voice/stand-in/xai.ts";
import type { VoicePresets, WirePreset } from "../packages/shared/voice-presets.ts";
import type { ElevenLabsAgent, ElevenLabsAgentNeed, ElevenLabsAgentState, KeyVerdict, SpeedChoice, Voice, VoiceServiceStatus, VoiceSettings } from "../packages/shared/voice-services.ts";
import type { VoicesInUse } from "../packages/shared/wire.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type PreviewRoute } from "./testing/preview-fixture.ts";
import { whatWentWrong } from "./testing/voice-choose-verdict.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-choose-shots" },
  only: { type: "string" },
  "run-before-page": { type: "string" },
  "probe-each-state": { type: "string" },
  width: { type: "string", default: "1706" }, height: { type: "string", default: "1010" },
} });
const shots = resolve(flags.out);
const only = flags.only ? new RegExp(flags.only) : null;

const MB = 1_000_000;
const RANGE: SpeedChoice = { kind: "range", min: 0.5, max: 1.5, step: 0.05 };
const WORDS: SpeedChoice = { kind: "words" };
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const NAMES = ["Alder", "Briar", "Cedar", "Dune", "Ember", "Fern", "Glen", "Heath", "Iris", "Juniper", "Kestrel", "Linden", "Moss", "Nettle", "Oak",
  "Pine", "Quince", "Reed", "Sage", "Thorn", "Umber", "Vale", "Wren", "Yarrow", "Zinnia", "Aspen", "Birch", "Clover", "Dahlia", "Elm"];
const LINES = ["Warm and clear", "Calm, low", "Bright", "Even and slow", "Friendly"];
const VOICES = NAMES.map((name, index) => ({ id: name.toLowerCase(), name, line: LINES[index % LINES.length], sampleUrl: SILENCE }));

type AgentChoice = { whose: "tako" } | { whose: "own"; id: string };
interface Scene {
  services: VoiceServiceStatus[];
  voice: VoiceSettings;
  local: { available: boolean; size: number; model: { phase: "missing" | "ready" } | { phase: "downloading" | "unfinished" | "failed"; received: number; total: number }; speeds: SpeedChoice; voices: Voice[]; defaultVoice: string };
  ownAgents: ElevenLabsAgent[];
  agent: ElevenLabsAgentState;
  verdict: KeyVerdict;
  checkMs: number;
  needs: ElevenLabsAgentNeed[];
  own: WirePreset[];
  inUse?: string;
}

const service = (id: VoiceServiceStatus["id"], calls: boolean, dictation: boolean, configured = false, speeds: SpeedChoice = RANGE): VoiceServiceStatus =>
  ({ id, calls, dictation, configured, ...(configured ? { last4: "9f2c" } : {}), speeds, models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });

function scene(change: Partial<Scene> & { configured?: readonly string[] } = {}): Scene {
  const configured = change.configured ?? [];
  const has = (id: string) => configured.includes(id);
  return {
    services: [
      service("deepgram", true, true, has("deepgram")), service("gemini", true, false, has("gemini"), WORDS), service("elevenlabs", true, true, has("elevenlabs")),
      service("openai", true, true, has("openai"), WORDS), service("xai", true, false, has("xai")), service("groq", false, true, has("groq")),
      service("assemblyai", false, true, has("assemblyai")), service("sarvam", false, true), service("soniox", false, true), service("own-server", false, true),
    ],
    voice: { callService: has("deepgram") ? "deepgram" : null, speaks: null, dictationHears: null, dictationThrough: has("deepgram") ? "deepgram" : null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null },
    local: { available: true, size: 185 * MB, model: { phase: "missing" }, speeds: { kind: "range", min: 0.7, max: 1.4, step: 0.05 }, voices: [{ id: "bm_george", name: "George", languages: ["en"] }], defaultVoice: "bm_george" },
    ownAgents: ["Front desk", "Booking helper", "Order status", "Night line", "Survey caller"].map((name) => ({ id: name.toLowerCase().replace(" ", "-"), name })),
    agent: { agent: null, takoAgent: false },
    verdict: { ok: true },
    checkMs: 0,
    needs: [],
    own: [],
    ...change,
  };
}

let now = scene();
const DOWNLOADING = { phase: "downloading", received: 74 * MB, total: 185 * MB } as const;
const CUT_SHORT = { phase: "unfinished", received: 74 * MB, total: 185 * MB } as const;

const closers: Array<() => Promise<void>> = [];
const answer = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const elevenLabs = await startElevenLabsStandIn();
closers.push(elevenLabs.stop);
const elevenLabsApi = elevenLabs.env.TAKO_ELEVENLABS_CALLS_API!;
const savedKeyCheck = createServer((req, res) => {
  void fetch(`${elevenLabsApi}${req.url}`, { headers: { "xi-api-key": String(req.headers["xi-api-key"]) } })
    .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
});
await new Promise<void>((listening) => savedKeyCheck.listen(0, "127.0.0.1", listening));
closers.push(() => new Promise((closed) => { savedKeyCheck.closeAllConnections(); savedKeyCheck.close(() => closed()); }));
const DEEPGRAM_ANSWERS_WITH = [
  ["anthropic", "claude-haiku-5-5", "Claude Haiku 5.5"], ["open_ai", "gpt-6-luna", "GPT-6 Luna"], ["open_ai", "gpt-5.6-luna", "GPT-5.6 Luna"], ["open_ai", "gpt-5.4-nano", "GPT-5.4 Nano"],
  ["open_ai", "gpt-5.4-mini", "GPT-5.4 Mini"], ["open_ai", "gpt-4.1-mini", "GPT-4.1 Mini"], ["open_ai", "gpt-4o-mini", "GPT-4o Mini"], ["anthropic", "claude-haiku-4-5", "Claude Haiku 4.5"],
  ["google", "gemini-3.8-flash", "Gemini 3.8 Flash"], ["anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5"], ["open_ai", "gpt-6.1-terra", "GPT-6.1 Terra"], ["open_ai", "gpt-5.5", "GPT-5.5"],
  ["open_ai", "gpt-4.1", "GPT-4.1"], ["open_ai", "gpt-9-new", "GPT-9 New"],
].map(([provider, id, name]) => ({ provider, id, name }));
const deepgramNoLongerLists = new Set<string>();
const deepgramModelList = createServer((req, res) => {
  if (req.url === "/v1/auth/token") return answer(res, 200, {});
  if (req.url !== "/v1/agent/settings/think/models") return answer(res, 404, {});
  answer(res, 200, { models: DEEPGRAM_ANSWERS_WITH.filter(({ id }) => !deepgramNoLongerLists.has(id)) });
});
await new Promise<void>((listening) => deepgramModelList.listen(0, "127.0.0.1", listening));
closers.push(() => new Promise((closed) => { deepgramModelList.closeAllConnections(); deepgramModelList.close(() => closed()); }));
const gemini = await startGeminiStandIn(), openAi = await startOpenAiStandIn(), xai = await startXaiStandIn(), dictation = await startDictationStandIn();
closers.push(gemini.stop, openAi.stop, xai.stop, dictation.stop);
const otherServices = {
  ...gemini.env, ...openAi.env, ...xai.env, TAKO_DICTATION_API: dictation.url,
  TAKO_DEEPGRAM_AGENT_URL: `ws://127.0.0.1:${(deepgramModelList.address() as AddressInfo).port}/v1/agent/converse`, TAKO_DEEPGRAM_API: `http://127.0.0.1:${(deepgramModelList.address() as AddressInfo).port}/v1`,
};
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));
const fixture = await launchVerificationServer({ ...process.env, ...elevenLabs.env, ...otherServices, TAKO_ELEVENLABS_API: `http://127.0.0.1:${(savedKeyCheck.address() as AddressInfo).port}` });
const outsideAddressesTried = () => {
  const tried = join(fixture.info.dataDir, "outside-addresses-tried.log");
  return existsSync(tried) ? [...new Set(readFileSync(tried, "utf8").trim().split("\n"))] : [];
};
const bodyOf = async (req: IncomingMessage): Promise<any> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
};
const found = (id: string | undefined) => now.services.find((one) => one.id === id);

function presetsNow(): VoicePresets {
  const keyOf = (id: "gemini" | "xai" | "openai" | "elevenlabs" | "deepgram") => (found(id)?.configured ? [] : [{ kind: "key" as const, service: id }]);
  const live = (id: "gemini" | "xai" | "openai"): WirePreset => ({ id, parts: { live: id }, runs: "on-the-service", models: {}, needs: keyOf(id) });
  const whole = (id: "elevenlabs" | "deepgram", models: WirePreset["models"]): WirePreset => ({ id, parts: { hears: { from: id }, thinks: { by: "service", service: id }, speaks: { from: id } }, runs: "on-the-service", models, needs: [...keyOf(id), ...(id === "elevenlabs" && now.agent.check?.ok === false ? [{ kind: "agent" as const }] : [])] });
  const computer: WirePreset = { id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } }, runs: "in-tako", models: { hears: "Moonshine", speaks: "Kokoro" },
    needs: !now.local.available ? [{ kind: "cannot-run", model: "voice" }] : now.local.model.phase === "ready" ? [] : [{ kind: "download", model: "voice", bytes: now.local.size }] };
  const builtIn = [live("gemini"), live("xai"), live("openai"), whole("elevenlabs", { hears: "Scribe v3 Live", thinks: "GLM 5.2", speaks: "Eleven v4 Turbo" }), whole("deepgram", { hears: "Flux", thinks: "Claude Haiku 5.5", speaks: "Flux" }), computer];
  const inUse = now.inUse ?? (now.voice.callService === "local" ? "computer" : now.voice.callService);
  const onCalls = [...builtIn, ...now.own].find(({ id }) => id === inUse), callsHear = onCalls && !("live" in onCalls.parts) ? { from: onCalls.parts.hears.from, name: onCalls.models.hears } : undefined;
  const own = now.voice.dictationHears, hears = own ?? (callsHear && { from: callsHear.from });
  const needs = hears && hears.from !== "local" && !found(hears.from)?.configured ? [{ kind: "key" as const, service: hears.from }] : [];
  const dictation = { offers: [], now: hears ? { hears, ...(own ? {} : { name: callsHear?.name }), needs } : null, ...(callsHear ? { callsHear } : {}) };
  return { inUse, builtIn, own: now.own, dictation } as VoicePresets;
}
function voicesInUse(): VoicesInUse | null {
  const { callService } = now.voice, held = found(callService ?? undefined);
  if (!callService || callService === "local" || !held) return null;
  return { list: callService, speeds: held.speeds, usual: VOICES[0]!.id, ...(held.configured ? { voices: VOICES } : { voices: [], trouble: "key" }) };
}
const settings = (): VoiceSettings => {
  const inUse = voicesInUse();
  return { ...now.voice, speaks: inUse && { list: inUse.list, speeds: inUse.speeds, hasKey: inUse.trouble !== "key" } };
};
const mix = (id: string, name: string, hears: string, speaks: string): WirePreset => ({ id, name, parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } }, runs: "in-tako", models: { hears, thinks: "Claude Haiku 5.5", speaks }, needs: [] });

const standIn: PreviewRoute[] = [
  { path: "/api/voice/presets", method: "GET", handler: (_req, res) => answer(res, 200, presetsNow()) },
  { path: "/api/voice/presets/in-use/voices", method: "GET", handler: (_req, res) => answer(res, 200, { inUse: voicesInUse() }) },
  { path: "/__voice/settings", handler: (_req, res) => answer(res, 200, settings()) },
  { path: "/api/voice/services", method: "GET", handler: (_req, res) => answer(res, 200, { services: now.services }) },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/voices$/, method: "GET", handler: (_req, res, match) => (found(match?.[1])?.configured ? answer(res, 200, { voices: VOICES }) : answer(res, 409, { error: "nothing-set-up" })) },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/check$/, method: "POST", handler: async (_req, res, match) => {
    await delay(now.checkMs);
    const checked = found(match?.[1]);
    if (now.verdict.ok && checked) Object.assign(checked, { configured: true, last4: "9f2c" });
    answer(res, 200, now.verdict);
  } },
  { path: "/api/voice/settings", method: "PATCH", handler: async (req, res) => { now.voice = { ...now.voice, ...(await bodyOf(req)) }; answer(res, 200, { voice: settings() }); } },
  { path: "/api/voice/local", method: "GET", handler: (_req, res) => answer(res, 200, { ...now.local, models: [], program: { bytes: 0 } }) },
  { path: "/api/voice/local/prepare", method: "POST", handler: (_req, res) => { now.local.model = DOWNLOADING; answer(res, 202, { model: now.local.model }); } },
  { path: "/api/voice/local/cancel", method: "POST", handler: (_req, res) => { if (now.local.model.phase !== "ready") now.local.model = { phase: "missing" }; answer(res, 200, { model: now.local.model }); } },
  { path: "/api/voice/local", method: "DELETE", handler: (_req, res) => {
    if (now.local.model.phase === "downloading") return answer(res, 409, { error: "The voice is still downloading.", model: now.local.model });
    now.local.model = { phase: "missing" };
    answer(res, 200, { model: now.local.model });
  } },
  { path: "/api/voice/elevenlabs/agents", method: "GET", handler: (_req, res) => answer(res, 200, { agents: now.ownAgents }) },
  { path: "/api/voice/elevenlabs/agent", method: "GET", handler: (_req, res) => answer(res, 200, now.agent) },
  { path: "/api/voice/elevenlabs/agent", method: "PUT", handler: async (req, res) => {
    const choice = await bodyOf(req) as AgentChoice;
    if (choice.whose === "own" && now.needs.length) return answer(res, 200, { ...now.agent, refused: { ok: false, reason: "not-ready", needs: now.needs } });
    now.agent = choice.whose === "tako"
      ? { agent: { whose: "tako", id: "tako-agent", name: "Tako" }, check: { ok: true }, takoAgent: true }
      : { agent: { whose: "own", ...now.ownAgents.find((one) => one.id === choice.id)! }, check: { ok: true }, takoAgent: now.agent.takoAgent };
    answer(res, 200, now.agent);
  } },
  { path: "/api/voice/elevenlabs/agent", method: "DELETE", handler: (_req, res) => { now.agent = { agent: null, takoAgent: now.agent.takoAgent }; answer(res, 200, now.agent); } },
  { path: "/api/voice/elevenlabs/tako-agent", method: "DELETE", handler: (_req, res) => {
    now.agent = { agent: now.agent.agent?.whose === "tako" ? null : now.agent.agent, ...(now.agent.agent?.whose === "own" ? { check: { ok: true } as const } : {}), takoAgent: false };
    answer(res, 200, now.agent);
  } },
];

const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: Number(flags.height), deviceScaleFactor: 1.5, mobile: false };
const report: Record<string, unknown> = {};

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("PATCH", "/api/config", { language: "en" });
  const { bot } = await api("POST", "/api/bots", { name: "Nova", greeting: false });
  await api("PATCH", `/api/bots/${bot.id}`, { color: "purple", voices: { deepgram: "ember" }, voiceSpeed: "1" });
  const mount = async (route: string, extraRoutes: PreviewRoute[]) => {
    const preview = await mountPreview(fixture, { entry: "/scripts/testing/voice-choose-preview.tsx", route, title: "Voice", logLevel: "warn", hmr: false, extraRoutes });
    closers.push(preview.close);
    return preview.previewUrl;
  };
  const wanted = (name: string) => !only || only.test(name);
  const withMyAnswers = ["setup", "settings", "bot", "gear", "on-the-line", "options", "presets", "unread"].some(wanted) ? await mount("/__voice-choose.html", standIn) : "";
  const withTheServersAnswers = ["elevenlabs", "gone", "microphone", "options", "elevenlabs-narrow", "presets-real", "dictation-real", "spanish-slider"].some(wanted) ? await mount("/__voice-real.html", []) : "";
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-choose-chrome-"));
  // Chrome 131 on Linux refuses to start as root with its sandbox on
  const page = await openHeadlessChrome(profile, ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : [])]);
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

    const open = async (view: string, ready: string, answers: "mine" | "server" = "mine", inThePhoneApp = false) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${answers === "mine" ? withMyAnswers : withTheServersAnswers}?view=${view}&bot=Nova&skin=grok-dark&answers=${answers}${inThePhoneApp ? "&phone=1" : ""}` });
      await page.until(`Boolean(document.querySelector("[data-preview-ready]") && document.querySelector(${JSON.stringify(ready)}))`, 90_000);
      await delay(900);
    };
    const press = async (selector: string, text?: string) => {
      const pressed = await page.evaluate(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const el = ${text === undefined ? "all[0]" : `all.find((one) => one.textContent.trim() === ${JSON.stringify(text)})`};
        if (!el) return false;
        el.click();
        return true;
      })()`);
      if (!pressed) throw new Error(`nothing to press: ${selector}${text ? ` "${text}"` : ""}`);
      await delay(700);
    };
    const type = async (selector: string, text: string) => {
      await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await page.send("Input.insertText", { text });
      await delay(200);
    };
    const measure = (expression: string) => page.evaluate(`JSON.stringify((() => { const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }; return ${expression}; })())`).then(JSON.parse);
    const point = async (selector: string, text?: string) => {
      const at = await measure(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((one) => one.getClientRects().length);
        const el = ${text === undefined ? "all[0]" : `all.find((one) => one.textContent.trim() === ${JSON.stringify(text)})`};
        if (!el) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!at) throw new Error(`nothing to point at: ${selector}${text ? ` "${text}"` : ""}`);
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await page.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
      }
      await delay(700);
    };
    const SETUP = `({ list: box(document.querySelector("[data-voice-setup-list]")), button: box(document.querySelector("[data-voice-continue], [data-voice-skip]")), rowButtons: [...document.querySelectorAll("[data-voice-setup-list] [data-button-look]:not([data-voice-local-clear])")].map(box),
      searchBoxes: document.querySelectorAll('input[type="search"], [role="searchbox"]').length, grid: (() => { const grid = document.querySelector("[data-voice-grid]"); return grid ? { ...box(grid), scrollbar: getComputedStyle(grid).scrollbarWidth, voices: grid.querySelectorAll("[data-voice]").length } : null; })() })`;
    const SLIDER = `(() => { const slider = document.querySelector("[data-speed-slider]"); if (!slider) return null; return { bar: box(slider.firstElementChild), knob: box(slider.querySelector("[data-slider-knob]")), dots: slider.querySelectorAll("[data-slider-dot]").length, value: slider.querySelector("[data-speed-value]").innerText }; })()`;
    const PAGE = `({ title: document.querySelector(".settings-pane-title")?.textContent, buttons: [...document.querySelectorAll(".settings-pane [data-button-look]")].map((el) => ({ text: el.textContent.trim(), ...box(el) })), headings: [...document.querySelectorAll("[data-settings-heading]")].map((el) => el.textContent), texts: (() => {
      const ownWords = (el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
      const lines = (el) => { const range = document.createRange(); range.selectNodeContents(el); const tops = [...range.getClientRects()].filter((one) => one.width > 0).map((one) => one.top).sort((a, b) => a - b); return tops.filter((top, at) => at === 0 || top - tops[at - 1] > 6).length; };
      const said = [...document.querySelectorAll(".settings-pane *")].filter((el) => ownWords(el) && el.getClientRects().length);
      return { wraps: said.filter((el) => lines(el) > 1).map((el) => el.textContent.trim().slice(0, 90)), cut: said.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible").map((el) => el.textContent.trim().slice(0, 90)) };
    })(), dialog: box(document.querySelector(".settings-window")), windowButtons: document.querySelectorAll("[data-window-buttons] button").length })`;
    const probe = flags["probe-each-state"] ? readFileSync(flags["probe-each-state"], "utf8") : null;
    const probed: Record<string, unknown> = {};
    report.probed = probed;
    const save = async (name: string, measures?: string) => {
      if (measures) report[name] = await measure(measures);
      if (probe) probed[name] = JSON.parse(await page.evaluate(probe));
      const file = join(shots, `${name}.png`);
      writeFileSync(file, await page.capture());
      console.log(file);
    };
    const tab = async (shift = false) => {
      for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, ...(shift ? { modifiers: 8 } : {}) });
    };
    const arrow = async (key: "ArrowDown" | "ArrowUp") => {
      for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "ArrowDown" ? 40 : 38 });
    };
    const FOCUSED = `(() => { const el = document.activeElement; const ring = getComputedStyle(el); const after = getComputedStyle(el, "::after");
      const holder = el.closest("[data-voice-agent], [data-voice-service]");
      return { what: holder?.getAttribute("data-voice-agent") ?? holder?.getAttribute("data-voice-service") ?? el.textContent.trim().slice(0, 40), role: el.getAttribute("role"),
        seenAsKeyboardFocus: el.matches(":focus-visible"), tint: ring.backgroundImage, ring: ring.outlineStyle + " " + ring.outlineWidth + " " + ring.outlineColor, ringOnItsRow: after.outlineStyle + " " + after.outlineWidth + " " + after.outlineColor }; })()`;

    if (wanted("presets-real")) {
      const SAYS = `({ rows: [...document.querySelectorAll("[data-voice-preset]")].map((row) => row.textContent), noneInUse: document.querySelector("[data-voice-none-in-use]")?.textContent ?? null })`;
      const shown = async (name: string) => { await open("settings", "[data-voice-preset]", "server"); await save(name, SAYS); };
      const use = (id: string | null) => api("PUT", "/api/voice/presets/in-use", { id });
      const before: VoicePresets = await api("GET", "/api/voice/presets");
      await use(null).then(() => shown("presets-real-server-none-in-use"));
      await api("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } } });
      await api("POST", "/api/voice/presets", { name: "Accurate hearing", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } } });
      const { own }: VoicePresets = await api("GET", "/api/voice/presets");
      await use(own[0]!.id).then(() => shown("presets-real-server"));
      await page.evaluate(`document.querySelector("[data-settings-scroll]")?.scrollTo(0, 99999); window.scrollTo(0, 99999);`);
      await delay(2500).then(() => save("presets-real-server-lower-part"));
      for (const { id } of own) await api("DELETE", `/api/voice/presets/${id}`);
      await use(before.inUse);
    }

    if (wanted("setup")) {
      now = scene();
      await open("setup", "[data-voice-setup-list]");
      await save("choose-01-setup-offer", SETUP);
      for (let presses = 0; presses < 40 && !(await page.evaluate(`document.activeElement?.matches('[data-voice-setup-list] [role="radio"]') ?? false`)); presses++) await tab();
      await arrow("ArrowDown");
      await delay(400);
      report.setupRadioFocus = await measure(FOCUSED);
      await save("choose-01f-setup-radio-focused");
      await press('[data-voice-service="gemini"] [role="radio"]');
      await save("choose-02-setup-gemini", SETUP);
      now.checkMs = 4000;
      await type('[data-voice-key="gemini"] input', "stand-in-key-not-real");
      await press('[data-voice-key="gemini"] [data-voice-key-save]');
      await save("choose-03-setup-checking", SETUP);
      now = scene({ verdict: { ok: false, reason: "refused" } });
      await open("setup", "[data-voice-setup-list]");
      await press('[data-voice-service="gemini"] [role="radio"]');
      await type('[data-voice-key="gemini"] input', "stand-in-key-not-real");
      await press('[data-voice-key="gemini"] [data-voice-key-save]');
      await save("choose-04-setup-refused", SETUP);
      now = scene({ configured: ["deepgram"] });
      now.voice = { ...now.voice, callService: null, dictationThrough: null };
      await open("setup", "[data-voice-setup-list]");
      await press("[data-voice-open]");
      await save("choose-05-setup-voices", SETUP);
      now = scene();
      await open("setup", "[data-voice-setup-list]");
      await press('[data-voice-service="local"] [role="radio"]');
      await save("choose-45-setup-local", SETUP);
      await press("[data-voice-download]");
      await delay(900);
      await save("choose-46-setup-local-loading", SETUP);
      now.local.model = { phase: "ready" };
      await delay(1200);
      await save("choose-47-setup-local-ready", SETUP);
      now = scene();
      now.local.model = CUT_SHORT;
      await open("setup", "[data-voice-setup-list]");
      await press('[data-voice-service="local"] [role="radio"]');
      await save("choose-47b-setup-local-cut-short", SETUP);
      await press("[data-voice-setup-list] [data-voice-local-clear]");
      await save("choose-47c-setup-local-cleared", SETUP);
      report.setupCutShortCleared = { server: now.local.model.phase };
      now = scene();
      await open("setup", "[data-voice-setup-list]");
      await press("[data-voice-skip]");
      report["choose-06-skip"] = { saved: now.voice, wentOn: await page.evaluate(`document.body.hasAttribute("data-setup-done") || !document.querySelector("[data-voice-setup-list]")`) };
      await open("chip", '[data-helper-step="voice"]');
      await save("choose-06-chip");
      await press('[data-helper-step="voice"]');
      await page.until(`Boolean(document.querySelector("[data-voice-add]"))`, 20_000);
      await delay(600);
      await save("choose-06-chip-opens-voice", PAGE);
    }

    if (wanted("settings")) {
      now = scene({ configured: ["deepgram"] });
      await open("settings", "[data-voice-add]");
      await save("choose-66-voice-one-service", PAGE);
      for (let presses = 0; presses < 40 && !(await page.evaluate(`document.activeElement?.matches('.settings-pane [data-voice-service="deepgram"]') ?? false`)); presses++) await tab();
      await delay(400);
      report.serviceRowFocus = await measure(FOCUSED);
      await tab(true);
      await delay(400);
      report.neighbourOfServiceRowFocus = await measure(FOCUSED);
      await tab();
      await save("choose-66f-service-row-focused");
      const SCROLL_THUMB = `(() => { const thumb = document.querySelector(".settings-scrollbar > div"); return thumb ? { opacity: getComputedStyle(thumb).opacity, width: thumb.getBoundingClientRect().width } : null; })()`;
      const restingThumb: Record<string, unknown> = {};
      for (const [name, nav] of [["voice", "voice"], ["general", "general"]] as const) {
        await press(`[data-settings-page="${nav}"]`);
        await page.evaluate(`document.querySelector("[data-settings-scroll]").scrollTop = 99999`);
        const whileScrolling = await measure(SCROLL_THUMB);
        await delay(2500);
        restingThumb[name] = { whileScrolling, atRest: await measure(SCROLL_THUMB), nativeBar: await page.evaluate(`getComputedStyle(document.querySelector("[data-settings-scroll]")).scrollbarWidth`) };
      }
      report.settingsScrollThumb = restingThumb;
      await press('[data-settings-page="voice"]');
      await page.evaluate(`document.querySelector("[data-settings-scroll]").scrollTop = 99999`);
      await delay(2500);
      await save("choose-71-voice-more-rows", PAGE);
      await press("[data-voice-add]");
      await save("choose-67-add-a-service", PAGE);
      await press('[data-voice-service="gemini"]');
      await save("choose-68-add-key", PAGE);
      now.verdict = { ok: false, reason: "refused" };
      await type('[data-voice-key="gemini"] input', "stand-in-key-not-real");
      await press('[data-voice-key="gemini"] [data-voice-key-save]');
      await save("choose-68b-key-refused", PAGE);
      report.refusedKeyShows = await page.evaluate(`document.querySelector("[data-voice-key-refused]")?.textContent ?? null`);
      now.verdict = { ok: true };
      await press('[data-voice-key="gemini"] [data-voice-key-save]');
      await delay(900);
      await save("choose-68c-key-saved", PAGE);

      now = scene({ configured: ["deepgram", "elevenlabs"] });
      await open("settings", '[data-voice-service="elevenlabs"]');
      await press('[data-voice-service="elevenlabs"]');
      await page.until(`Boolean(document.querySelector("[data-voice-agent]"))`, 20_000);
      await delay(500);
      await save("choose-69-elevenlabs", PAGE);
      await page.evaluate(`document.querySelector('[data-voice-agent="tako"] [role="radio"]').focus()`);
      await arrow("ArrowDown");
      await arrow("ArrowDown");
      await arrow("ArrowUp");
      await delay(400);
      report.arrowKeysAmongAgents = await measure(FOCUSED);
      await press('[data-voice-use="calls"] [data-button-look]');
      await delay(600);
      await save("choose-82-elevenlabs-calls-on", PAGE);
      await press("[data-voice-agent-remove]");
      await save("choose-83-remove-agent-asks");
      await press('[role="dialog"] button, [role="alertdialog"] button', "Cancel");
      await press('[data-voice-use="calls"] [data-button-look]', "Stop using");
      now.needs = ["private", "job-tool"];
      await press('[data-voice-agent="front-desk"] [role="radio"]');
      await press('[data-voice-use="calls"] [data-button-look]');
      await delay(600);
      await save("choose-84-agent-cannot-take-calls", PAGE);
      report.sentence84 = await page.evaluate(`document.querySelector('[data-settings-block="voice-use-calls"] [role="alert"]')?.textContent ?? null`);

      now = scene({ configured: ["deepgram"] });
      await open("settings", "[data-voice-add]");
      await press("[data-voice-add]");
      await press('[data-voice-service="local"]');
      await save("choose-70a-this-computer", PAGE);
      await press("[data-voice-local-act]");
      await delay(900);
      await save("choose-70-this-computer-downloading", PAGE);
      now.local.model = { phase: "ready" };
      await delay(1200);
      await save("choose-85-this-computer-downloaded", PAGE);

      now = scene({ configured: ["deepgram"] });
      now.local.model = CUT_SHORT;
      await open("settings", "[data-voice-add]");
      await press("[data-voice-add]");
      await press('[data-voice-service="local"]');
      await save("choose-70b-this-computer-cut-short", PAGE);
      await press("[data-voice-local-clear]");
      await save("choose-70c-this-computer-cleared", PAGE);
      report.cutShortCleared = { server: now.local.model.phase, page: await page.evaluate(`document.querySelector("[data-voice-local]").getAttribute("data-voice-local")`) };
    }

    if (wanted("dictation-real")) {
      const ROW = '[data-settings-block="voice-dictation-use"]';
      const SAYS = `(() => { const row = document.querySelector('[data-settings-block="voice-dictation-use"] [data-setting-row], [data-settings-block="voice-live-dictation"] [data-setting-row]'); return row && { title: row.querySelector("[data-row-title]")?.textContent, hint: row.querySelector("[data-row-hint]")?.textContent, picker: row.querySelector("[data-voice-part-list]")?.textContent, buttons: [...row.querySelectorAll("[data-button-look]")].map((el) => el.textContent), listed: [...document.querySelectorAll("[data-voice-part-list-row]")].map((el) => el.textContent), ...box(row), sideways: document.documentElement.scrollWidth > innerWidth }; })()`;
      const toVoice = (inThePhoneApp = false) => open("settings", "[data-voice-preset]", "server", inThePhoneApp);
      const toDictation = async (inThePhoneApp = false) => { await toVoice(inThePhoneApp); await page.evaluate(`document.querySelector(${JSON.stringify(ROW)}).scrollIntoView({ block: "center" })`); await delay(1200); };
      const openList = () => press(`${ROW} [data-voice-part-list]`);
      const toGemini = () => toVoice().then(() => press('[data-voice-preset="gemini"]')).then(() => delay(1500));
      const use = (id: string | null) => api("PUT", "/api/voice/presets/in-use", { id });
      const pick = (dictationHears: unknown) => api("PATCH", "/api/voice/settings", { dictationHears });
      const keys = (tts: Record<string, string>) => api("PUT", "/api/config", { tts });
      const before: VoicePresets = await api("GET", "/api/voice/presets");
      await keys({ key: STAND_IN_KEYS.good, deepgramKey: STAND_IN_KEYS.good, geminiKey: STAND_IN_KEYS.good });
      await api("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } } });
      await api("POST", "/api/voice/presets", { name: "Accurate hearing", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } } });
      const { own }: VoicePresets = await api("GET", "/api/voice/presets");
      await pick(null);
      await use(own[0]!.id);
      await toVoice().then(() => save("dictation-74-voice-page"));
      await toDictation().then(() => save("dictation-18-same-as-calls", SAYS));
      await openList().then(() => save("dictation-19-list-open", SAYS)); await toGemini().then(() => save("dictation-live-voice-page-not-in-use", SAYS));
      if (narrow) {
        await toDictation(true).then(openList).then(() => save("dictation-phone-app-list-with-this-phone", SAYS));
        await press('[data-voice-part-list-row="this-phone"]').then(() => save("dictation-phone-app-this-phone-picked", SAYS));
        await toVoice().then(() => press(`[data-voice-preset="${own[0]!.id}"]`)).then(() => delay(1500));
        await press('[data-voice-part="hears"] [data-voice-part-list]').then(() => save("dictation-phone-preset-page-hears-list-open"));
      }
      await use("gemini").then(() => toDictation()).then(() => save("dictation-live-voice-after-the-switch", SAYS));
      await openList().then(() => save("dictation-live-voice-after-the-switch-list-open", SAYS));
      await toGemini().then(() => save("dictation-32-live-voice-page", SAYS));
      await use(own[0]!.id).then(() => pick(null)).then(() => keys({ deepgramKey: "" }));
      await toDictation().then(() => save("dictation-follows-a-part-without-its-key", SAYS)); await open("bot", "[data-voice-mic]", "server").then(() => press('[data-voice-mic="start"]')).then(() => delay(2500)).then(() => save("dictation-notice-without-a-key", `document.querySelector("[data-dictation-trouble]")?.textContent ?? null`));
      await use("gemini").then(() => toDictation()).then(() => save("dictation-live-voice-nothing-ready", SAYS));
      await openList().then(() => save("dictation-live-voice-nothing-ready-list-open", SAYS));
      await toGemini().then(() => save("dictation-32-live-voice-page-nothing-ready", SAYS));
      await use(null).then(() => toDictation()).then(() => save("dictation-nothing-in-use-for-calls", SAYS));
      await use("computer").then(() => toDictation()).then(() => save("dictation-model-still-to-download", SAYS));
      for (const { id } of own) await api("DELETE", `/api/voice/presets/${id}`);
      await keys({ key: "", geminiKey: "" });
      await pick(null);
      await use(before.inUse);
    }

    if (wanted("presets")) {
      const LIST = `({ rows: [...document.querySelectorAll("[data-voice-preset]")].map((row) => ({ id: row.dataset.voicePreset, says: row.textContent, ...box(row) })), inUse: [...document.querySelectorAll(".settings-pane *")].filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent === "In use")).length,  headings: [...document.querySelectorAll("[data-settings-heading]")].map((el) => el.textContent), sideways: document.documentElement.scrollWidth > innerWidth })`;
      const lowerPart = async (name: string) => { await page.evaluate(`document.querySelector("[data-settings-scroll]")?.scrollTo(0, 99999); window.scrollTo(0, 99999);`); await delay(2500); await save(name); };
      const toVoice = () => open("settings", "[data-voice-preset]");
      now = scene(); await toVoice().then(() => save("presets-fresh", LIST)).then(() => lowerPart("presets-fresh-lower-part")).then(toVoice);
      for (let presses = 0; presses < 60 && !(await page.evaluate(`document.activeElement?.matches('[data-voice-preset="deepgram"]') ?? false`)); presses++) await tab();
      report.presetRowFocus = await measure(FOCUSED);
      await save("presets-row-focused");
      for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
      report.presetOpenedByKeyboard = await delay(900).then(() => page.evaluate(`document.querySelector("[data-voice-page]")?.getAttribute("data-voice-page") ?? null`));
      await save("presets-opened-by-keyboard");
      now = scene({ configured: ["elevenlabs", "openai"], inUse: "daily-calls", own: [mix("daily-calls", "Daily calls", "Moonshine", "Eleven v4 Turbo"), mix("accurate-hearing", "Accurate hearing", "Moonshine", "Eleven v4")] }); await toVoice().then(() => save("presets-in-use", LIST)).then(() => lowerPart("presets-in-use-lower-part"));
      now = scene({ configured: ["elevenlabs"], inUse: "elevenlabs", agent: { agent: { whose: "tako", id: "tako-agent", name: "Tako" }, check: { ok: false, reason: "gone" }, takoAgent: false } });
      now.voice.callService = "elevenlabs"; await toVoice().then(() => save("presets-agent-gone", `[...document.querySelectorAll('[data-voice-preset] [role="alert"]')].map((el) => el.textContent)`));
      now = scene(); now.local.available = false; await toVoice().then(() => save("presets-cannot-run", `(() => { const row = document.querySelector('[data-voice-preset="computer"]'); return { says: row.textContent, opens: row.matches("button, a, [tabindex]") }; })()`));
    }

    if (wanted("unread")) { now = scene({ configured: ["deepgram"] }); await (await import("./testing/voice-unread-scene.ts")).shootReadsThatFail(standIn, { open, save, press, page }); }
    if (wanted("bot")) {
      now = scene({ configured: ["deepgram"] });
      await open("bot", '[data-panel-tabs] [data-tab="advanced"]');
      await press('[data-panel-tabs] [data-tab="advanced"]');
      await page.until(`Boolean(document.querySelector("[data-speed-slider]"))`, 30_000);
      await delay(600);
      await save("choose-44-bot-voice", `({ slider: ${SLIDER}, rows: [...document.querySelectorAll("[data-panel-row]")].map((el) => el.dataset.panelRow), hear: Boolean(document.querySelector("[data-voice-hear]")) })`);
      const rowsBelow = `JSON.stringify(["speed", "language"].map((row) => document.querySelector('[data-panel-row="' + row + '"]').getBoundingClientRect().top))`;
      const closed = await page.evaluate(rowsBelow);
      await press("[data-voice-open]");
      await save("choose-49-bot-voice-open", SETUP);
      report.voiceListLiesOver = { closed, open: await page.evaluate(rowsBelow), panel: await measure(`box(document.querySelector("[data-voice-panel]"))`) };
      for (const voice of VOICES) voice.sampleUrl = "";
      await open("bot", '[data-panel-tabs] [data-tab="advanced"]');
      await press('[data-panel-tabs] [data-tab="advanced"]');
      await page.until(`Boolean(document.querySelector("[data-speed-slider]"))`, 30_000);
      await delay(600);
      await save("choose-44b-bot-voice-no-sample");
      report.voiceWithNoSample = await measure(`({ row: document.querySelector('[data-panel-row="voice"]').textContent, playButtons: document.querySelectorAll('[data-panel-row="voice"] [data-voice-hear]').length, languagePill: getComputedStyle(document.querySelector('[data-panel-select="language"]')).backgroundColor, voicePill: getComputedStyle(document.querySelector("[data-voice-open]")).backgroundColor })`);
      for (const voice of VOICES) voice.sampleUrl = SILENCE;
    }

    if (wanted("spanish-slider")) {
      await api("PUT", "/api/config", { tts: { deepgramKey: STAND_IN_KEYS.good } });
      await api("PUT", "/api/voice/presets/in-use", { id: "deepgram" });
      await api("PATCH", `/api/bots/${bot.id}`, { voiceLanguage: "es-ES", voiceSpeed: "1.25" });
      const CARD = `(() => { const card = document.querySelector("[data-voice-open]")?.closest("[data-settings-rows], section, div"); return { says: (document.querySelector('[role="tabpanel"]') ?? document.body).textContent.replace(/\\s+/g, " ").slice(0, 400), slider: document.querySelector('input[type="range"]')?.getAttribute("aria-valuetext") ?? (document.querySelector('input[type="range"]') ? "there" : null), loading: document.body.textContent.includes("Loading voices") }; })()`;
      const seen: Record<string, unknown> = report.spanishSlider = {};
      for (const time of ["first", "second"]) {
        await open("bot", '[data-panel-tabs] [data-tab="advanced"]', "server");
        await point('[data-panel-tabs] [data-tab="advanced"]');
        await delay(250);
        seen[`${time} time, at once`] = await measure(CARD);
        await delay(5000);
        seen[`${time} time, after five seconds`] = await measure(CARD);
        await save(`bot-voice--built-first-wide-deepgram-spanish-${time}-time`);
      }
    }
    if (wanted("on-the-line")) {
      now = scene({ configured: ["elevenlabs"] });
      now.voice = { ...now.voice, callService: "elevenlabs" };
      for (const [state, presetName] of [["own-preset", "Daily calls"], ["long-name", "Calls with the whole family on Sunday evenings and on every public holiday"]] as const) {
        await open(`gear&preset-name=${encodeURIComponent(presetName)}`, "[data-call-gear]");
        await save(`call-gear--built-first-${narrow ? "390" : "wide"}-${state}`, `({ says: document.querySelector("[data-call-on-the-line]").textContent, name: box(document.querySelector("[data-call-on-the-line]")), button: box(document.querySelector("[data-call-gear-settings]")), tray: box(document.querySelector("[data-call-gear]")), sideways: document.documentElement.scrollWidth > innerWidth })`);
      }
    }
    if (wanted("gear")) {
      now = scene({ configured: ["deepgram"] });
      await open("gear", "[data-call-gear]");
      await save("choose-20-call-gear", `({ slider: ${SLIDER}, tray: box(document.querySelector("[data-call-gear]")), setup: ${SETUP} })`);
      now = scene({ configured: ["deepgram", "gemini"] });
      now.voice = { ...now.voice, callService: "gemini" };
      await open("gear", "[data-call-gear]");
      await save("choose-50-call-gear-three", `({ slider: ${SLIDER} })`);
    }
    if (wanted("elevenlabs")) {
      const { account } = elevenLabs;
      const frontDesk = addOwnAgent(account, "Front desk", "private");
      account.tools.set(account.agents.get(frontDesk)!.conversation_config.agent.prompt.tool_ids[0], { tool_config: { type: "client", name: "look_up", expects_response: true } });
      addOwnAgent(account, "Booking helper");
      addOwnAgent(account, "Order status");
      const inTheAccount = () => ({ agents: [...account.agents.values()].map((agent) => agent.name as string).sort(), tools: account.tools.size });
      const saved = async () => ({ agent: (await api("GET", "/api/voice/elevenlabs/agent") as ElevenLabsAgentState).agent, calls: (await api("GET", "/api/config")).voice?.callService ?? null });
      const callsRow = `(() => { const group = document.querySelector('[data-settings-block="voice-use-calls"]'), row = group.querySelector('[data-voice-use="calls"]'); return { inUse: row.hasAttribute("data-in-use"), says: group.textContent, warns: group.querySelector('[role="alert"]')?.textContent ?? null, room: (() => { const alert = group.querySelector('[role="alert"]'); if (!alert) return null; const onOneLine = alert.cloneNode(true); onOneLine.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;width:max-content"; alert.parentElement.append(onOneLine); const needs = onOneLine.getBoundingClientRect().width; onOneLine.remove(); return { has: alert.getBoundingClientRect().width, needs, height: alert.getBoundingClientRect().height, button: box(row.querySelector("[data-button-look]")), row: box(row) }; })() }; })()`;
      const seen: Record<string, unknown> = {};
      report.elevenLabsOnTheRealRoutes = seen;

      await open("settings", "[data-voice-add]", "server");
      await press("[data-voice-add]");
      await press('[data-voice-service="elevenlabs"]');
      const before = inTheAccount();
      await type('[data-voice-key="elevenlabs"] input', STAND_IN_KEYS.good);
      await press('[data-voice-key="elevenlabs"] [data-voice-key-save]');
      await page.until(`Boolean(document.querySelector("[data-voice-agent]"))`, 30_000);
      await delay(800);
      await save("real-69-elevenlabs-key-saved", PAGE);
      seen.keySaved = { accountBefore: before, accountAfter: inTheAccount(), saved: await saved(), agentsListed: await measure(`[...document.querySelectorAll("[data-voice-agent] [role=radio] > span:first-child")].map((el) => el.textContent)`), calls: await measure(callsRow) };

      await press('[data-voice-use="calls"] [data-button-look]', "Use for calls");
      await page.until(`document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`, 30_000);
      await delay(500);
      await save("real-82-tako-made-for-you-in-use", PAGE);
      seen.takoMadeForYou = { account: inTheAccount(), saved: await saved(), calls: await measure(callsRow) };

      await press('[data-voice-agent="' + frontDesk + '"] [role="radio"]');
      await page.until(`Boolean(document.querySelector('[data-settings-block="voice-use-calls"] [role="alert"]'))`, 30_000);
      await delay(500);
      await save("real-84-agent-cannot-take-calls", PAGE);
      seen.cannotTakeCalls = { account: inTheAccount(), saved: await saved(), calls: await measure(callsRow) };

      await press("[data-voice-agent] [role=radio]", "Booking helper");
      await page.until(`document.querySelector('[data-settings-block="voice-use-calls"]').textContent.includes("Booking helper")`, 30_000);
      await delay(500);
      await save("real-82b-own-agent-in-use", PAGE);
      seen.ownAgent = { saved: await saved(), calls: await measure(callsRow) };

      await press("[data-voice-agent-remove]");
      await save("real-83-remove-asks-first");
      seen.removeAsks = { dialog: await page.evaluate(`document.querySelector('[role="dialog"], [role="alertdialog"]')?.textContent ?? null`), accountWhileAsking: inTheAccount() };
      await press('[role="dialog"] button, [role="alertdialog"] button', "Cancel");
      seen.removeCancelled = { account: inTheAccount() };

      await press('[data-voice-use="calls"] [data-button-look]', "Stop using");
      await page.until(`!document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`, 30_000);
      await delay(500);
      await save("real-stop-using", PAGE);
      seen.stopUsing = { account: inTheAccount(), saved: await saved(), calls: await measure(callsRow) };

      await press("[data-voice-agent-remove]");
      await press('[role="dialog"] button, [role="alertdialog"] button', "Remove agent");
      await page.until(`!document.querySelector("[data-voice-agent-remove]")`, 30_000);
      await delay(500);
      await save("real-83b-agent-removed", PAGE);
      seen.removed = { account: inTheAccount(), saved: await saved() };

    }

    if (wanted("gone")) {
      const { account } = elevenLabs;
      const lacking = (name: string, ...lacks: ElevenLabsAgentNeed[]) => {
        const id = addOwnAgent(account, name);
        const agent = account.agents.get(id)!;
        const mayBeSet = agent.platform_settings.overrides.conversation_config_override;
        if (lacks.includes("private")) agent.platform_settings.auth.enable_auth = false;
        if (lacks.includes("voice")) mayBeSet.tts.voice_id = false;
        if (lacks.includes("instructions")) mayBeSet.agent.prompt.prompt = false;
        if (lacks.includes("job-tool")) account.tools.set(agent.conversation_config.agent.prompt.tool_ids[0], { tool_config: { type: "client", name: "look_up", expects_response: true } });
        if (lacks.includes("sound")) agent.conversation_config.tts.agent_output_audio_format = "ulaw_8000";
        return id;
      };
      const reasons = {
        one: lacking("Night line", "sound"),
        two: lacking("Front desk", "private", "job-tool"),
        three: lacking("Weekend line", "private", "job-tool", "sound"),
        four: lacking("Spare line", "private", "voice", "job-tool", "sound"),
        five: lacking("Old line", "private", "voice", "instructions", "job-tool", "sound"),
      };
      const takoAtTheService = () => [...account.agents].find(([, agent]) => agent.name === "Tako")?.[0];
      const agentsNamedTako = () => [...account.agents.values()].filter((agent) => agent.name === "Tako").length;
      const VOICE_PAGE = "[data-voice-preset]";
      const inUse = `document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`;
      const openElevenLabs = async () => {
        await open("settings", VOICE_PAGE, "server");
        await point('.settings-pane [data-voice-service="elevenlabs"]');
        await page.until(`Boolean(document.querySelector('[data-voice-agent="tako"]'))`, 30_000);
        await delay(800);
      };
      const CALLS = `(() => { const group = document.querySelector('[data-settings-block="voice-use-calls"]'), row = group.querySelector('[data-voice-use="calls"]'); const alert = group.querySelector('[role="alert"]');
        const lines = (() => { if (!alert) return 0; const range = document.createRange(); range.selectNodeContents(alert); const tops = [...range.getClientRects()].filter((one) => one.width > 0).map((one) => one.top).sort((a, b) => a - b); return tops.filter((top, at) => at === 0 || top - tops[at - 1] > 6).length; })();
        return { inUse: row.hasAttribute("data-in-use"), warns: alert?.textContent ?? null, lines, button: row.querySelector("[data-button-look]")?.textContent.trim() ?? null,
          takoRow: document.querySelector('[data-voice-agent="tako"]').textContent, removeButtons: document.querySelectorAll("[data-voice-agent-remove]").length }; })()`;
      const PLACES = `(() => { const scroll = document.querySelector("[data-settings-scroll]");
        const place = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top + scroll.scrollTop, r.right, r.bottom + scroll.scrollTop]; };
        const words = (el) => { const range = document.createRange(); range.selectNodeContents(el); return place(range); };
        const group = (kind) => document.querySelector('[data-settings-block="voice-use-' + kind + '"]');
        const calls = group("calls"), dictation = group("dictation");
        return { "the Calls heading": place(calls.querySelector("[data-settings-group-head]")), "the word Calls": words(calls.querySelector("[data-settings-heading]")), "the Calls button": place(calls.querySelector("[data-button-look]")),
          ...Object.fromEntries([...calls.querySelectorAll("[data-setting-row]")].map((row) => ["the row " + row.querySelector("[data-row-title]").textContent, place(row)])),
          "the Dictation heading": place(dictation.querySelector("[data-settings-group-head]")), "the Dictation button": place(dictation.querySelector("[data-button-look]")),
          ...Object.fromEntries([...document.querySelectorAll("[data-voice-agent]")].flatMap((row) => { const name = row.querySelector("[role=radio]").firstElementChild; return [["the radio of " + name.textContent, place(row.firstElementChild)], ["the name " + name.textContent, words(name)]]; })) }; })()`;
      type Places = Record<string, [number, number, number, number]>;
      const places: Record<string, Places> = {};
      const said: Record<string, unknown> = {};
      const gone: Record<string, unknown> = {};
      report.callsRowPlaces = places;
      report.callsRowSays = said;
      report.agentGoneAtTheService = gone;
      const look = async (state: string, picture: string) => {
        places[state] = await measure(PLACES);
        said[state] = await measure(CALLS);
        await save(picture, PAGE);
      };

      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      await openElevenLabs();
      await look("key saved", "steady-1-key-saved");
      await point('[data-voice-use="calls"] [data-button-look]', "Use for calls");
      await page.until(inUse, 30_000);
      await delay(500);
      await look("in use", "steady-2-in-use");
      for (const [count, id] of Object.entries(reasons)) {
        const before = await page.evaluate(`document.querySelector('[data-settings-block="voice-use-calls"] [role="alert"]')?.textContent ?? ""`);
        await point(`[data-voice-agent="${id}"] [role="radio"]`);
        await page.until(`(document.querySelector('[data-settings-block="voice-use-calls"] [role="alert"]')?.textContent ?? "") !== ${JSON.stringify(before)}`, 30_000);
        await delay(500);
        await look(`${count} reason${count === "one" ? "" : "s"}`, `steady-3-${count}`);
      }

      account.agents.delete(takoAtTheService()!);
      await open("settings", VOICE_PAGE, "server");
      await point('.settings-pane [data-voice-service="elevenlabs"]');
      await page.until(`Boolean(document.querySelector('[data-voice-agent="tako"]'))`, 30_000);
      await delay(800);
      await look("Tako's agent gone", "gone-2-elevenlabs-page");
      await point('[data-voice-agent="tako"] [role="radio"]');
      await page.until(inUse, 15_000).catch(() => {});
      await delay(500);
      gone.afterChoosingTako = { agentsNamedTako: agentsNamedTako(), tools: account.tools.size };
      await look("Tako's agent made again", "gone-3-tako-chosen-again");

    }

    if (wanted("options")) {
      const places: Record<string, Record<string, number[]>> = report.optionsPlaces = {};
      const said: Record<string, unknown> = report.optionsSaid = {};
      const PLACES = `(() => { const scroll = document.querySelector("[data-settings-scroll]"); const scrolled = scroll ? scroll.scrollTop : 0;
        const place = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top + scrolled, r.right, r.bottom + scrolled].map((edge) => Math.round(edge * 100) / 100); };
        const shown = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length && !el.closest('[role="listbox"]'));
        const out = {};
        const put = (name, el) => { let key = name; for (let again = 2; key in out; again++) key = name + " #" + again; out[key] = place(el); };
        for (const row of shown("[data-setting-row]")) put("row: " + row.querySelector("[data-row-title]").textContent, row);
        for (const head of shown("[data-settings-group-head]")) put("heading: " + (head.querySelector("[data-settings-heading]")?.textContent ?? ""), head);
        for (const select of shown("[data-settings-select]")) put("select: " + select.getAttribute("data-settings-select"), select);
        for (const service of shown("[data-voice-service], [data-voice-add]")) put("service row: " + (service.getAttribute("data-voice-service") ?? "add"), service);
        for (const agent of shown("[data-voice-agent]")) put("agent row: " + agent.querySelector("[role=radio]").firstElementChild.textContent, agent);
        for (const button of shown("[data-button-look]")) {
          const head = button.closest("[data-settings-group-head]"), row = button.closest("[data-setting-row]");
          if (head) put("button of heading: " + head.querySelector("[data-settings-heading]").textContent, button);
          else if (row && !button.hasAttribute("data-voice-models-again")) put("button of row: " + row.querySelector("[data-row-title]").textContent, button);
          else put("button: " + button.textContent.trim(), button);
        }
        return out; })()`;
      const look = async (state: string, picture: string) => {
        await page.evaluate(`(() => { const scroll = document.querySelector("[data-settings-scroll]"); if (scroll) scroll.scrollTop = 0; })()`);
        await delay(250);
        places[state] = await measure(PLACES);
        await save(picture);
      };
      const good = STAND_IN_KEYS.good;
      const saved = async () => (await api("GET", "/api/config")).voice as VoiceSettings;
      const toVoice = async () => { await open("settings", '[data-settings-select="voice-pause"]', "server"); await delay(600); };
      const toService = async (id: string) => {
        await toVoice();
        await point(`[data-voice-service="${id}"]`);
        await page.until(`Boolean(document.querySelector('[data-voice-page="${id}"] ~ [data-settings-block^="voice-use"] [data-voice-use]'))`, 30_000);
        await delay(1200);
      };
      const select = (name: string) => `[data-settings-select="${name}"]`;
      const selectSays = (name: string): Promise<string | null> => page.evaluate(`document.querySelector(${JSON.stringify(select(name))})?.textContent ?? null`);
      const rowSays = (title: string): Promise<string | null> => page.evaluate(`[...document.querySelectorAll("[data-setting-row]")].find((row) => row.getClientRects().length && row.querySelector("[data-row-title]").textContent === ${JSON.stringify(title)})?.querySelector("[data-row-hint]")?.textContent ?? null`);
      const OPTION = '[data-dropdown-list]:not([data-closed]) [role="listbox"] [role="option"]';
      const callWith = async (callService: string) => { await api("PATCH", "/api/voice/settings", { callService }); await toVoice(); };
      const pick = async (name: string, label: string) => { await point(select(name)); await point(OPTION, label); await delay(500); };
      const typed = async (text: string) => { await page.send("Input.insertText", { text }); await delay(250); };
      const key = async (name: string, code: number, more: object = {}) => {
        for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, ...more });
        await delay(200);
      };
      const clearTyped = async () => {
        await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] });
        await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
        await key("Backspace", 8);
      };
      const LIST = `(() => { const list = document.querySelector('[data-dropdown-list]:not([data-closed]) [role="listbox"]'); const edge = list.getBoundingClientRect();
        return { list: box(list), longerThanItShows: list.scrollHeight > list.clientHeight, scrollbar: getComputedStyle(list).scrollbarWidth, searchBoxes: document.querySelectorAll('input[type="search"], [role="searchbox"]').length,
          headings: [...list.querySelectorAll("[data-select-heading]")].map((heading) => ({ says: [...heading.children].map((part) => part.textContent).join(" | "), fromTheListsBottom: edge.bottom - heading.getBoundingClientRect().bottom })),
          options: [...list.querySelectorAll('[role="option"]')].map((option) => ({ says: option.textContent, ticked: option.getAttribute("aria-selected") === "true" })) }; })()`;

      await api("PUT", "/api/config", { tts: { deepgramKey: good } });
      await toService("deepgram");
      await look("deepgram, dictation not in use", "options-01a-deepgram-dictation-not-in-use");
      await point('[data-voice-use="dictation"] [data-button-look]', "Use for dictation");
      await page.until(`document.querySelector('[data-voice-use="dictation"]').hasAttribute("data-in-use")`, 15_000);
      await look("deepgram, as saved", "options-01-deepgram-page");
      await point(select("voice-model-answering"));
      said.deepgramAnsweringList = await measure(LIST);
      await look("deepgram, answering list open", "options-02-deepgram-answering-list-open");
      await page.evaluate(`document.querySelector('[data-dropdown-list]:not([data-closed]) [role="listbox"]').scrollTop = 99999`);
      await delay(400);
      said.deepgramAnsweringListAtItsEnd = await measure(LIST);
      await save("options-02b-deepgram-answering-list-at-its-end");
      await point(OPTION, "GPT-4o Mini");
      said.modelPicked = { rowShows: await selectSays("voice-model-answering"), saved: (await saved()).models };
      await look("deepgram, another model picked", "options-01b-deepgram-another-model-picked");
      deepgramNoLongerLists.add("gpt-4o-mini");
      await toService("deepgram");
      said.dropped = { rowSays: await rowSays("Answering model"), rowShows: await selectSays("voice-model-answering"), saved: (await saved()).models };
      await look("deepgram, saved model dropped", "options-10-saved-model-no-longer-offered");
      await pick("voice-model-answering", "Claude Haiku 5.5Recommended");
      said.pickedAgain = { rowSays: await rowSays("Answering model"), rowShows: await selectSays("voice-model-answering"), saved: (await saved()).models };
      await look("deepgram, picked again", "options-10b-picked-again");
      deepgramNoLongerLists.clear();

      await toVoice();
      await look("voice page, no words", "options-08a-voice-page-no-words-yet");
      await point("[data-voice-words-edit]");
      for (const word of ["Nova", "Quill", "Brightwater", "Pell Street", "Kestrel CI"]) await typed(`${word},`);
      await typed("nightly build");
      await key("Enter", 13);
      await typed("Marlow");
      said.wordsWhileTyping = { saved: (await saved()).words, rowSays: await rowSays("Words to know") };
      await look("voice page, words being filled in", "options-09-voice-page-words-to-know-being-filled-in");
      await clearTyped();
      await point("[data-voice-words-edit]");
      said.wordsDone = { saved: (await saved()).words, rowSays: await rowSays("Words to know"), count: await page.evaluate(`document.querySelector("[data-voice-words-count]")?.textContent ?? null`) };
      await look("voice page, Deepgram in use", "options-08-voice-page-shared-settings");
      await point(select("voice-pause"));
      await save("options-08d-voice-page-pause-list-open");
      await point(OPTION, "Long");
      said.pauseLong = { rowShows: await selectSays("voice-pause"), saved: (await saved()).pause };
      await pick("voice-pause", "Short");
      said.pauseShort = { rowShows: await selectSays("voice-pause"), saved: (await saved()).pause };
      await pick("voice-pause", "Normal");

      await api("PUT", "/api/config", { xai: { key: good } });
      await toService("xai");
      await look("grok, not in use", "options-07-grok-xai-page");
      await callWith("xai");
      said.grokInUse = { pause: await rowSays("Pause before it answers"), words: await rowSays("Words to know") };
      await look("voice page, Grok in use, two services", "options-08b-voice-page-note-when-grok-is-in-use");
      await api("PUT", "/api/config", { openai: { key: good } });
      await toService("openai");
      await look("openai, not in use", "options-06-openai-page");
      await toVoice();
      await look("voice page, Grok in use", "options-08b2-voice-page-grok-in-use-three-services");
      await callWith("openai");
      said.openAiInUse = { pause: await rowSays("Pause before it answers"), words: await rowSays("Words to know") };
      await look("voice page, OpenAI in use", "options-08c-voice-page-note-when-openai-is-in-use");
      await callWith("deepgram");
      said.deepgramInUse = { pause: await rowSays("Pause before it answers"), words: await rowSays("Words to know") };
      await look("voice page, Deepgram in use, three services", "options-08e-voice-page-deepgram-in-use-three-services");

      await api("PUT", "/api/config", { tts: { geminiKey: good } });
      await toService("gemini");
      await look("gemini, not in use", "options-05-google-gemini-page");
      await pick("voice-model-answering", "Gemini 4 Live");
      await point('[data-voice-use="calls"] [data-button-look]', "Use for calls");
      await page.until(`document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`, 15_000);
      await look("gemini, in use", "options-05b-google-gemini-in-use");
      gemini.answerGoodKeyWith(401);
      await toService("gemini");
      said.listUnread = { rowSays: await rowSays("Model"), rowShows: await selectSays("voice-model-answering"), saved: (await saved()).models };
      await look("gemini, list not read", "options-11-model-list-not-read");
      await point(select("voice-model-answering"));
      said.listUnreadOffers = await measure(LIST);
      await save("options-11a-model-list-not-read-list-open");
      await key("Escape", 27);
      gemini.answerGoodKeyWith(null);
      await point("[data-voice-models-again]");
      await page.until(`!document.querySelector("[data-voice-models-again]")`, 15_000);
      await delay(400);
      said.listReadAgain = { rowSays: await rowSays("Model"), rowShows: await selectSays("voice-model-answering") };
      await look("gemini, list read again", "options-11b-model-list-read-again");

      const frontDesk = addOwnAgent(elevenLabs.account, "Front desk");
      addOwnAgent(elevenLabs.account, "Booking helper");
      await api("PUT", "/api/config", { tts: { key: good } });
      const toElevenLabs = async () => { await toService("elevenlabs"); await page.until(`Boolean(document.querySelector("[data-voice-agent]"))`, 30_000); await delay(800); };
      const callsFootnote = (): Promise<string | null> => page.evaluate(`document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')?.textContent ?? null`);
      await toElevenLabs();
      await look("elevenlabs, key saved", "options-03a-elevenlabs-key-saved");
      await point('[data-voice-use="calls"] [data-button-look]', "Use for calls");
      await page.until(`document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`, 30_000);
      await delay(600);
      said.takoAgent = { answering: await selectSays("voice-model-answering"), voice: await selectSays("voice-model-voice"), under: await callsFootnote() };
      await look("elevenlabs, Tako's agent in use", "options-03-elevenlabs-tako-agent");
      await open("bot", '[data-panel-tabs] [data-tab="advanced"]', "server");
      await point('[data-panel-tabs] [data-tab="advanced"]');
      await page.until(`Boolean(document.querySelector("[data-voice-open]"))`, 30_000);
      await delay(600);
      await point("[data-voice-open]");
      said.voiceList = await measure(`({ voices: [...document.querySelectorAll("[data-voice-grid] [data-voice]")].map((voice) => ({ says: voice.textContent, play: Boolean(voice.querySelector("[aria-pressed]")), emptySeat: Boolean(voice.querySelector("[data-voice-no-sample]")) })), scrollbar: getComputedStyle(document.querySelector("[data-voice-grid]")).scrollbarWidth, searchBoxes: document.querySelectorAll('input[type="search"], [role="searchbox"]').length })`);
      await save("options-12-voice-picker-list-elevenlabs");
      await toElevenLabs();
      await point(`[data-voice-agent="${frontDesk}"] [role="radio"]`);
      await page.until(`(document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')?.textContent ?? "").includes("Front desk")`, 30_000);
      await delay(600);
      said.ownAgent = {
        pickers: await page.evaluate(`JSON.stringify(["answering", "voice"].map((use) => document.querySelector('[data-settings-select="voice-model-' + use + '"]')?.textContent ?? null))`).then(JSON.parse),
        setIn: await page.evaluate(`JSON.stringify([...document.querySelectorAll("[data-voice-model-set-in]")].map((el) => el.textContent))`).then(JSON.parse), under: await callsFootnote(),
      };
      await look("elevenlabs, own agent in use", "options-04-elevenlabs-own-agent");

      await toVoice();
      await point("[data-voice-words-edit]");
      await typed("x".repeat(51));
      said.wordTooLong = { rowSays: await rowSays("Words to know"), saved: (await saved()).words.length };
      await save("options-09b-voice-page-word-over-fifty-letters");
      await clearTyped();
      await typed(`${Array.from({ length: 94 }, (_, at) => `place ${at + 1}`).join(",")},`);
      await typed("one more");
      await key("Enter", 13);
      said.listFull = { rowSays: await rowSays("Words to know"), saved: (await saved()).words.length, count: await page.evaluate(`document.querySelector("[data-voice-words-count]")?.textContent ?? null`) };
      await save("options-09c-voice-page-hundred-words");
      await clearTyped();
      await point("[data-voice-words-edit]");

      const staged = async (state: string, picture: string, calls: string, dictation: string, ignores: Record<string, Partial<VoiceServiceStatus["acts"]>> = {}) => {
        now = scene({ configured: ["deepgram", "openai", "xai", "groq"] });
        now.local.model = { phase: "ready" };
        now.services.push({ ...service("deepgram", true, true), id: "local", acts: { pause: false, wordsInCalls: false, wordsInDictation: false } } as unknown as VoiceServiceStatus);
        for (const [id, acts] of Object.entries(ignores)) Object.assign(found(id)!.acts, acts);
        now.voice = { ...now.voice, callService: calls, dictationThrough: dictation, words: ["Nova", "Quill", "Brightwater"] } as VoiceSettings;
        await open("settings", '[data-settings-select="voice-pause"]');
        await delay(600);
        said[state] = { pause: await rowSays("Pause before it answers"), words: await rowSays("Words to know") };
        await look(state, picture);
      };
      await staged("staged, every setting acts", "options-13-staged-every-setting-acts", "deepgram", "deepgram");
      await staged("staged, the pause has no effect", "options-13a-staged-pause-note", "xai", "deepgram", { xai: { pause: false } });
      await staged("staged, the words have no effect on calls", "options-13b-staged-words-note-calls", "openai", "deepgram", { openai: { wordsInCalls: false } });
      await staged("staged, the words have no effect on dictation", "options-13c-staged-words-note-dictation", "deepgram", "groq", { groq: { wordsInDictation: false } });
      await staged("staged, the words have no effect on either", "options-13d-staged-words-one-note-for-both", "openai", "groq", { openai: { wordsInCalls: false }, groq: { wordsInDictation: false } });
      await staged("staged, calls with the voice on this computer", "options-13e-staged-this-computer-calls", "local", "deepgram");
      await staged("staged, calls and dictation on this computer", "options-13f-staged-this-computer-both", "local", "local");
    }

    if (narrow && wanted("elevenlabs-narrow")) {
      const { account } = elevenLabs;
      const widths: Record<string, unknown> = report.elevenLabsRowWidths = {};
      const WIDTHS = `(() => {
        const wide = (el) => Math.round(el.getBoundingClientRect().width * 10) / 10;
        const lines = (el) => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size; };
        const key = document.querySelector("[data-voice-key-saved]"), last = key.querySelector("[data-voice-key-last4]"), keyRow = key.parentElement.getBoundingClientRect();
        const note = document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]');
        const sentence = note.querySelector('[role="alert"] span:last-child') ?? note.firstElementChild;
        return {
          window: innerWidth, sideways: document.documentElement.scrollWidth > innerWidth,
          key: { row: wide(key.parentElement), lastFour: last.textContent, lastFourInsideTheRow: last.getBoundingClientRect().width > 0 && last.getBoundingClientRect().right <= key.getBoundingClientRect().right + 0.5 && key.getBoundingClientRect().right <= keyRow.right },
          headings: [...document.querySelectorAll("[data-settings-heading]")].map((heading) => ({ heading: heading.textContent, lines: lines(heading) })),
          underCalls: { card: wide(document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-rows]')), sentence: wide(sentence), lines: lines(sentence), says: note.textContent, cut: sentence.scrollHeight > sentence.clientHeight + 1 },
          modelRows: [...document.querySelectorAll('[data-settings-block^="voice-use"] [data-setting-row]')].map((row) => ({ row: row.querySelector("[data-row-title]").textContent, width: wide(row), text: wide(row.querySelector("[data-row-title]").parentElement) })),
          agents: [...document.querySelectorAll("[data-voice-agent]")].map((row) => { const text = row.querySelector("[role=radio]"), button = row.querySelector("[data-button-look]");
            return { agent: text.firstElementChild.textContent, row: wide(row), text: wide(text), lines: Math.round(text.getBoundingClientRect().height / 18), ...(button ? { button: button.textContent.trim(), buttonUnderTheText: button.getBoundingClientRect().top >= text.getBoundingClientRect().bottom } : {}) }; }),
        }; })()`;
      const toElevenLabs = async () => {
        await open("settings", '[data-settings-select="voice-pause"]', "server");
        await point('[data-voice-service="elevenlabs"]');
        await page.until(`Boolean(document.querySelector("[data-voice-agent]"))`, 30_000);
        await delay(1200);
      };
      const look = async (state: string) => {
        widths[state] = await measure(WIDTHS);
        await save(`phone-${flags.width}-elevenlabs-${state}`);
        await page.evaluate(`document.querySelector("[data-settings-scroll], .settings-pane")?.scrollTo?.(0, 99999); window.scrollTo(0, 99999); for (const el of document.querySelectorAll("*")) if (el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY !== "visible") el.scrollTop = 99999;`);
        await delay(400);
        await save(`phone-${flags.width}-elevenlabs-${state}-lower-part`);
      };
      const faulty = addOwnAgent(account, "Old line");
      const old = account.agents.get(faulty)!, mayBeSet = old.platform_settings.overrides.conversation_config_override;
      old.platform_settings.auth.enable_auth = false;
      mayBeSet.tts.voice_id = mayBeSet.agent.prompt.prompt = false;
      account.tools.set(old.conversation_config.agent.prompt.tool_ids[0], { tool_config: { type: "client", name: "look_up", expects_response: true } });
      old.conversation_config.tts.agent_output_audio_format = "ulaw_8000";
      const frontDesk = addOwnAgent(account, "Front desk");
      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      await toElevenLabs();
      await look("1-not-used");
      await point('[data-voice-use="calls"] [data-button-look]', "Use for calls");
      await page.until(`document.querySelector('[data-voice-use="calls"]').hasAttribute("data-in-use")`, 30_000);
      await delay(800);
      await look("2-used");
      account.agents.delete([...account.agents].find(([, agent]) => agent.name === "Tako")![0]);
      await toElevenLabs();
      await look("3-agent-gone");
      const pickAgent = async (id: string, shows: string) => {
        await point(`[data-voice-agent="${id}"] [role="radio"]`);
        await page.until(`(document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')?.textContent ?? "").includes(${JSON.stringify(shows)})`, 30_000);
        await delay(800);
      };
      await pickAgent(frontDesk, "Front desk");
      await look("4-own-agent");
      await pickAgent(faulty, "Old line");
      await look("5-own-agent-with-five-faults");
    }

    if (wanted("microphone")) {
      await page.send("Browser.grantPermissions", { permissions: ["audioCapture"] });
      await open("settings", "[data-voice-add]", "server");
      await delay(1500);
      report.microphone = await measure(`({ permission: document.querySelector(".settings-pane [data-voice-mic]")?.getAttribute("data-voice-mic") ?? "no row", pickers: [...document.querySelectorAll('[role="combobox"]')].map((el) => el.getAttribute("aria-label")) })`);
      await save("real-microphone-allowed");
    }
    report.outsideAddressesTried = outsideAddressesTried();
    report.errors = errors;
  } finally {
    await page.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const wrong = whatWentWrong(report, narrow);
  report.wrong = wrong;
  writeFileSync(join(shots, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  for (const close of closers) await close().catch(() => {});
  await fixture.close();
}
