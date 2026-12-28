import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { VoiceParts, VoicePresets, WirePreset } from "../packages/shared/voice-presets.ts";
import type { ElevenLabsAgentState, LocalModelState, VoiceModel, VoiceServiceStatus, VoiceSettings } from "../packages/shared/voice-services.ts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ModelFile } from "../apps/server/local-voice/models.ts";
import { MOONSHINE } from "../apps/server/local-voice/shelf.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startDictationStandIn } from "../apps/server/voice/stand-in/dictation.ts";
import { startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../apps/server/voice/stand-in/gemini.ts";
import { startOpenAiStandIn } from "../apps/server/voice/stand-in/openai.ts";
import { startXaiStandIn } from "../apps/server/voice/stand-in/xai.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "../apps/server/testing/claude-on-calls.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type PreviewRoute } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-preset-shots" },
  "run-before-page": { type: "string" },
  "probe-each-state": { type: "string" },
  language: { type: "string", default: "en" },
  answers: { type: "string", default: "stand-in" },
  width: { type: "string", default: "1706" }, height: { type: "string", default: "1010" },
  scenes: { type: "string", default: "page" },
} });
const shots = resolve(flags.out);
const MB = 1_000_000;
const HEARS_BYTES = 120 * MB, SPEAKS_BYTES = 65 * MB;
const LONG_NAME = "Calls for the long drive home with the windows down, weekdays";

type Keyed = "gemini" | "xai" | "openai" | "elevenlabs" | "deepgram";
interface Scene {
  keys: Set<Keyed>;
  inUse: string | null;
  own: WirePreset[];
  downloaded: boolean;
  downloading: boolean;
  canRunOnThisComputer: boolean;
  signedIn: boolean;
  agent: ElevenLabsAgentState;
  voice: VoiceSettings;
  files?: { moonshine?: LocalModelState; kokoro?: LocalModelState; programLeft?: number };
}

const TAKO_AGENT: ElevenLabsAgentState = { agent: { whose: "tako", id: "tako-agent", name: "Tako" }, check: { ok: true }, takoAgent: true };
const MODELS: Record<string, VoiceModel[]> = {
  "gemini/answering": [{ id: "gemini-live-1", name: "Gemini Live 1" }, { id: "gemini-4-live", name: "Gemini 4 Live" }],
  "xai/answering": [{ id: "grok-live", name: "Grok Live" }],
  "openai/answering": [{ id: "gpt-live", name: "GPT Live" }], "openai/hearing": [{ id: "gpt-live-transcribe", name: "GPT Live Transcribe" }],
  "elevenlabs/answering": [{ id: "glm-52", name: "GLM 5.2" }, { id: "gemini-4-flash", name: "Gemini 4 Flash" }],
  "elevenlabs/voice": [{ id: "eleven_v4_turbo", name: "Eleven v4 Turbo" }, { id: "eleven_v4", name: "Eleven v4" }],
  "elevenlabs/hearing": [{ id: "scribe_v2_realtime", name: "Scribe v2 Realtime" }],
  "deepgram/answering": [{ id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }, { id: "gpt-5.4-mini", name: "GPT-5.4 Mini" }],
  "deepgram/hearing": [{ id: "nova-3", name: "Nova-3" }, { id: "flux", name: "Flux" }],
};
const USES: Record<Keyed, VoiceServiceStatus["models"]> = { gemini: ["answering"], xai: ["answering"], openai: ["answering", "hearing"], elevenlabs: ["answering", "voice", "hearing"], deepgram: ["answering", "hearing"] };

function scene(change: Partial<Omit<Scene, "keys" | "voice">> & { keys?: readonly Keyed[] } = {}): Scene {
  return {
    inUse: null, own: [], downloaded: false, downloading: false, canRunOnThisComputer: true, signedIn: true, agent: { agent: null, takoAgent: false }, ...change,
    keys: new Set(change.keys),
    voice: { callService: null, speaks: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null },
  };
}
let now = scene();
let halfFilesLeft = 0;

const keyNeeds = (...ids: readonly string[]) => ids.filter((id) => id !== "local" && !now.keys.has(id as Keyed)).map((service) => ({ kind: "key" as const, service: service as Keyed }));
const PROGRAM_BYTES = 12 * MB;
const fileOf = (id: string, bytes: number): LocalModelState => now.files?.[id as "moonshine"] ?? (now.downloaded ? { phase: "ready" } : now.downloading ? { phase: "downloading", received: Math.round(bytes * 0.4) } : { phase: "missing" });
const receivedOf = (id: string, bytes: number): number => { const state = fileOf(id, bytes); return state.phase === "ready" ? bytes : "received" in state ? state.received : 0; };
const downloads = (hears: boolean, speaks: boolean) => [
  ...(hears && receivedOf("moonshine", HEARS_BYTES) < HEARS_BYTES ? [{ kind: "download" as const, model: "moonshine", downloads: ["moonshine"], bytes: HEARS_BYTES }] : []),
  ...(speaks && receivedOf("kokoro", SPEAKS_BYTES) < SPEAKS_BYTES ? [{ kind: "download" as const, model: "kokoro", downloads: ["kokoro"], bytes: SPEAKS_BYTES }] : []),
  ...((hears || speaks) && now.files?.programLeft ? [{ kind: "download" as const, model: "program", downloads: [], bytes: PROGRAM_BYTES }] : []),
];
const noAi = () => (now.signedIn ? [] : [{ kind: "engine" as const, why: "none-signed-in" as const }]);
const mix = (id: string, name: string, speaks: "local" | "elevenlabs" | "deepgram", speaksModel: string): WirePreset => ({
  id, name, parts: { hears: { from: "local" }, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: speaks } },
  runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: speaksModel }, needs: [],
});

function presetsNow(): VoicePresets {
  const picked = (id: Keyed, use: "answering" | "voice") => MODELS[`${id}/${use}`]!.find((model) => model.id === now.voice.models[id]?.[use])?.name ?? MODELS[`${id}/${use}`]![0]!.name;
  const live = (id: "gemini" | "xai" | "openai"): WirePreset => ({ id, parts: { live: id }, runs: "on-the-service", models: { live: picked(id, "answering") }, needs: keyNeeds(id) });
  const whole = (id: "elevenlabs" | "deepgram", hears: string, speaks: string): WirePreset => ({
    id, parts: { hears: { from: id }, thinks: { by: "service", service: id }, speaks: { from: id } }, runs: "on-the-service",
    models: { hears, thinks: picked(id, "answering"), speaks }, needs: [...keyNeeds(id), ...(id === "elevenlabs" && now.keys.has(id) && !now.agent.agent ? [{ kind: "agent" as const }] : [])],
  });
  const computer: WirePreset = {
    id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } }, runs: "in-tako",
    models: { hears: "Moonshine", ...(now.signedIn ? { thinks: "Claude Sonnet 5" } : {}), speaks: "Kokoro" }, needs: [...downloads(true, true), ...noAi()],
    ...(now.signedIn ? { thinksUnpicked: { instanceId: "claude", engine: "claudeAgent" as const, model: "claude-sonnet-5" } } : {}),
  };
  const own = now.own.map((preset) => ("live" in preset.parts ? preset : { ...preset, needs: [...keyNeeds(preset.parts.hears.from, preset.parts.speaks.from), ...downloads(preset.parts.hears.from === "local", preset.parts.speaks.from === "local"), ...noAi()] }));
  return { inUse: now.inUse, builtIn: [live("gemini"), live("xai"), live("openai"), whole("elevenlabs", "Scribe v2 Realtime", picked("elevenlabs", "voice")), whole("deepgram", "Flux", "Aura-2"), computer], own };
}

function partsNow(): VoiceParts {
  const onComputer = (id: string, name: string, bytes: number) => {
    const model = { id, name, languages: ["en"], onComputer: { bytes, state: fileOf(id, bytes) } };
    return { from: "local" as const, hasKey: true, recommended: model, rest: "listed" as const, models: [model] };
  };
  return { thinks: [], hears: [onComputer("moonshine", "Moonshine", HEARS_BYTES)], speaks: [onComputer("kokoro", "Kokoro", SPEAKS_BYTES)] };
}

const servicesNow = (): VoiceServiceStatus[] => (Object.keys(USES) as Keyed[]).map((id) => ({
  id, calls: true, dictation: USES[id].includes("hearing"), configured: now.keys.has(id), ...(now.keys.has(id) ? { last4: "4f2a" } : {}), models: USES[id], acts: { pause: true, wordsInCalls: true, wordsInDictation: true },
}));
const localNow = () => {
  const model = (id: string, name: string, part: "hear" | "speak", bytes: number) => ({ id, name, part, languages: ["en"], bytes, bytesLeft: bytes - receivedOf(id, bytes), state: fileOf(id, bytes), runsOn: now.files ? [{ path: "program", bytes: PROGRAM_BYTES, bytesLeft: now.files.programLeft ?? 0 }] : [] });
  return {
    available: now.canRunOnThisComputer, size: HEARS_BYTES + SPEAKS_BYTES, model: now.downloaded ? { phase: "ready" } : now.downloading ? { phase: "downloading", received: 74 * MB } : { phase: "missing" },
    models: [model("moonshine", "Moonshine", "hear", HEARS_BYTES), model("kokoro", "Kokoro", "speak", SPEAKS_BYTES)], program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "",
  };
};
const callServiceOf = (id: string | null): VoiceSettings["callService"] => (id === null ? null : id === "computer" ? "local" : id in USES ? id as Keyed : now.voice.callService);

const answer = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const bodyOf = async (req: IncomingMessage): Promise<any> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
};
const use = (id: string | null) => { now.inUse = id; now.voice = { ...now.voice, callService: callServiceOf(id) }; };

const standIn: PreviewRoute[] = [
  { path: "/__voice/settings", handler: (_req, res) => answer(res, 200, now.voice) },
  { path: "/api/voice/presets", method: "GET", handler: (_req, res) => answer(res, 200, presetsNow()) },
  { path: "/api/voice/parts", method: "GET", handler: (_req, res) => answer(res, 200, partsNow()) },
  { path: "/api/voice/presets/in-use", method: "PUT", handler: async (req, res) => { use((await bodyOf(req)).id); answer(res, 200, presetsNow()); } },
  { path: /^\/api\/voice\/presets\/([\w-]+)$/, method: "PATCH", handler: async (req, res, match) => {
    const { name } = await bodyOf(req);
    now.own = now.own.map((preset) => (preset.id === match![1] ? { ...preset, name } : preset));
    answer(res, 200, presetsNow().own.find((preset) => preset.id === match![1]));
  } },
  { path: /^\/api\/voice\/presets\/([\w-]+)$/, method: "DELETE", handler: (_req, res, match) => {
    now.own = now.own.filter((preset) => preset.id !== match![1]);
    if (now.inUse === match![1]) use(null);
    answer(res, 200, presetsNow());
  } },
  { path: "/api/voice/services", method: "GET", handler: (_req, res) => answer(res, 200, { services: servicesNow() }) },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/models\/(\w+)$/, method: "GET", handler: (_req, res, match) => {
    const [, id, kind] = match!, models = MODELS[`${id}/${kind}`] ?? [], picked = now.voice.models[id as Keyed]?.[kind as "answering"] ?? null;
    answer(res, 200, { models, recommended: models[0]?.id, picked, inUse: picked ?? models[0]?.id });
  } },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/check$/, method: "POST", handler: (_req, res, match) => { now.keys.add(match![1] as Keyed); answer(res, 200, { ok: true }); } },
  { path: "/api/voice/settings", method: "PATCH", handler: async (req, res) => {
    const { models, ...rest } = await bodyOf(req);
    const picks: Record<string, Record<string, string>> = structuredClone(now.voice.models);
    for (const [id, uses] of Object.entries(models ?? {}) as Array<[string, Record<string, string | null>]>) {
      for (const [kind, model] of Object.entries(uses)) { picks[id] = { ...picks[id] }; if (model) picks[id]![kind] = model; else delete picks[id]![kind]; }
    }
    now.voice = { ...now.voice, ...rest, models: picks };
    answer(res, 200, { voice: now.voice });
  } },
  { path: "/api/voice/local", method: "GET", handler: (_req, res) => answer(res, 200, localNow()) },
  { path: "/api/voice/local/prepare", method: "POST", handler: (_req, res) => { now.downloading = true; answer(res, 200, localNow()); } },
  { path: "/api/voice/local/cancel", method: "POST", handler: (_req, res) => { now.downloading = false; halfFilesLeft += 1; answer(res, 200, localNow()); } },
  { path: "/api/voice/local", method: "DELETE", handler: (_req, res) => { halfFilesLeft -= 1; answer(res, 200, localNow()); } },
  { path: "/api/voice/elevenlabs/agents", method: "GET", handler: (_req, res) => answer(res, 200, { agents: [{ id: "front-desk", name: "Front desk" }, { id: "booking-helper", name: "Booking helper" }] }) },
  { path: "/api/voice/elevenlabs/agent", method: "GET", handler: (_req, res) => answer(res, 200, now.agent) },
  { path: "/api/voice/elevenlabs/agent", method: "PUT", handler: (_req, res) => { now.agent = TAKO_AGENT; answer(res, 200, now.agent); } },
  { path: "/api/voice/elevenlabs/agent", method: "DELETE", handler: (_req, res) => { now.agent = { agent: null, takoAgent: now.agent.takoAgent }; use(null); answer(res, 200, now.agent); } },
];

const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: Number(flags.height), deviceScaleFactor: 1.5, mobile: false };
const report: Record<string, unknown> = {};
const wrong: string[] = [];
const closers: Array<() => Promise<void>> = [];
process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));
const realServer = flags.answers === "server";

async function standInServices(): Promise<NodeJS.ProcessEnv> {
  const elevenLabs = await startElevenLabsStandIn();
  const elevenLabsApi = elevenLabs.env.TAKO_ELEVENLABS_CALLS_API!;
  const savedKeyCheck = createServer((req, res) => {
    void fetch(`${elevenLabsApi}${req.url}`, { headers: { "xi-api-key": String(req.headers["xi-api-key"]) } })
      .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
  });
  const deepgram = createServer((req, res) => {
    if (req.url === "/v1/auth/token") return answer(res, 200, {});
    if (req.url !== "/v1/agent/settings/think/models") return answer(res, 404, {});
    answer(res, 200, { models: [{ provider: "anthropic", id: "claude-haiku-5-5", name: "Claude Haiku 5.5" }, { provider: "open_ai", id: "gpt-5.4-mini", name: "GPT-5.4 Mini" }] });
  });
  for (const server of [savedKeyCheck, deepgram]) {
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    closers.push(() => new Promise((closed) => { server.closeAllConnections(); server.close(() => closed()); }));
  }
  const gemini = await startGeminiStandIn(), openAi = await startOpenAiStandIn(), xai = await startXaiStandIn(), dictation = await startDictationStandIn();
  closers.push(elevenLabs.stop, gemini.stop, openAi.stop, xai.stop, dictation.stop);
  const deepgramAt = `127.0.0.1:${(deepgram.address() as AddressInfo).port}`;
  return {
    ...elevenLabs.env, ...gemini.env, ...openAi.env, ...xai.env, TAKO_DICTATION_API: dictation.url, TAKO_ELEVENLABS_API: `http://127.0.0.1:${(savedKeyCheck.address() as AddressInfo).port}`,
    TAKO_DEEPGRAM_AGENT_URL: `ws://${deepgramAt}/v1/agent/converse`, TAKO_DEEPGRAM_API: `http://${deepgramAt}/v1`,
  };
}

const modelDir = mkdtempSync(join(tmpdir(), "tako-voice-preset-models-"));
closers.push(async () => rmSync(modelDir, { recursive: true, force: true }));
function putOnThisComputer(files: readonly ModelFile[]): void {
  for (const file of files.flatMap((one) => (one.unzipsTo ? [one.unzipsTo] : one.keepFromArchive ?? [one]))) {
    const place = join(modelDir, file.path);
    mkdirSync(dirname(place), { recursive: true });
    const made = openSync(place, "w");
    ftruncateSync(made, file.bytes);
    closeSync(made);
  }
}
const fixture = await launchVerificationServer({ ...process.env, ...CLAUDE_THAT_USES_A_CALLS_FUNCTIONS, ...(realServer ? await standInServices() : {}), ...(flags.scenes === "unsaved" || flags.scenes.startsWith("setup") ? { TAKO_VOICE_MODELS_DIR: modelDir } : {}) });

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  const { instances } = await api("GET", "/api/instances") as { instances: Array<{ instanceId: string; driverKind: string }> };
  const usual = instances.find(({ driverKind }) => driverKind === "claudeAgent");
  await api("PATCH", "/api/config", { language: flags.language, ...(usual ? { defaultModelSelection: { instanceId: usual.instanceId, model: "claude-sonnet-5" } } : {}) });
  const preview = await mountPreview(fixture, { entry: "/scripts/testing/voice-preset-preview.tsx", route: "/__voice-preset.html", title: "Voice", logLevel: "warn", hmr: false, extraRoutes: realServer ? [] : standIn });
  closers.push(preview.close);
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-preset-chrome-"));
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
    const probe = flags["probe-each-state"] ? readFileSync(flags["probe-each-state"], "utf8") : null;
    const probed: Record<string, unknown> = {};

    const open = async (preset: string | null, removed: readonly string[] = []) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?skin=grok-dark&language=${flags.language}&answers=${flags.answers}${preset ? `&preset=${preset}` : ""}${removed.map((id) => `&removed=${id}`).join("")}` });
      await page.until(`Boolean(document.querySelector("[data-preview-ready]") && document.querySelector(${JSON.stringify(preset ? "[data-voice-page]" : "[data-voice-preset]")}))`, 90_000);
      await delay(1200);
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
      await delay(900);
    };
    const SEEN = `JSON.stringify((() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      const pane = document.querySelector(".settings-pane") ?? document.body;
      const ownWords = (el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
      const said = [...pane.querySelectorAll("*")].filter((el) => ownWords(el) && el.getClientRects().length);
      return {
        title: document.querySelector("[data-voice-page] h3")?.textContent ?? null,
        parts: [...document.querySelectorAll("[data-voice-part]")].map((row) => ({ part: row.dataset.voicePart, says: row.textContent, ...box(row) })),
        marks: [...document.querySelectorAll("[data-voice-part] > span:first-child")].map((mark) => { const r = mark.getBoundingClientRect(); return (r.left + r.right) / 2; }),
        buttons: [...pane.querySelectorAll("[data-button-look]")].map((el) => ({ text: el.textContent.trim(), disabled: el.disabled, ...box(el) })),
        inUse: document.querySelectorAll('[data-voice-use="calls"][data-in-use]').length,
        warnings: [...document.querySelectorAll('[data-voice-part] [role="alert"]')].map((el) => el.closest("[data-voice-part]").dataset.voicePart),
        rows: [...document.querySelectorAll("[data-voice-preset]")].map((row) => ({ id: row.dataset.voicePreset, says: row.querySelector("[data-row-hint]")?.textContent ?? "", trouble: row.querySelector("[data-preset-trouble]")?.textContent ?? null, troubleBesideTheLine: (() => { const trouble = row.querySelector("[data-preset-trouble]"); return trouble ? Math.abs(trouble.getBoundingClientRect().top - trouble.previousElementSibling.getBoundingClientRect().top) < 4 : null; })(), ownInUse: !row.dataset.voiceService && Boolean(row.querySelector("[data-preset-state]")) })),
        cut: said.filter((el) => !el.title && !el.closest("[data-voice-key-saved]") && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible").map((el) => el.textContent.trim().slice(0, 90)),
        sideways: document.documentElement.scrollWidth > innerWidth,
        narrowestTitle: Math.min(...[...document.querySelectorAll("[data-voice-part] [data-row-title]")].map((el) => el.getBoundingClientRect().width)),
        underTheCall: document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')?.textContent ?? null,
        callHead: document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-group-head]')?.textContent ?? null,
        dictation: (() => { const group = document.querySelector('[data-settings-block="voice-live-dictation"]'); return group ? { says: group.textContent, picker: group.querySelector("[data-settings-select]")?.textContent ?? null } : null; })(),
        liveModel: (() => {
          const model = document.querySelector("[data-voice-live-model] [data-settings-select], [data-voice-live-model] [data-voice-part-value]");
          const rows = [...document.querySelectorAll("[data-voice-live-rows] [data-voice-part]")];
          if (!model || rows.length !== 3) return null;
          const m = box(model), first = box(rows[0]), last = box(rows[2]), words = Math.max(...rows.map((row) => box(row.querySelector("[data-row-hint]")).right));
          return { rightOfTheWords: m.left - words, fromTheMiddle: (m.top + m.bottom) / 2 - (first.top + last.bottom) / 2, belowTheRows: m.top - last.bottom };
        })(),
        outsideItsCard: [...document.querySelectorAll("[data-voice-live-model]")].filter((el) => { const card = el.closest("[data-settings-rows]").getBoundingClientRect(), r = el.getBoundingClientRect(); return r.right > card.right + 1 || r.bottom > card.bottom + 1; }).length,
      };
    })())`;
    const save = async (name: string) => {
      await page.evaluate(`document.querySelector("[data-preset-trouble]")?.scrollIntoView({ block: "center" })`);
      const seen = JSON.parse(await page.evaluate(SEEN));
      report[name] = seen;
      if (probe) probed[name] = JSON.parse(await page.evaluate(probe));
      writeFileSync(join(shots, `${name}.png`), await page.capture());
      console.log(join(shots, `${name}.png`));
      if (seen.sideways) wrong.push(`${name}: the page scrolls sideways`);
      if (seen.parts.length && seen.narrowestTitle < 60) wrong.push(`${name}: a part's title has only ${seen.narrowestTitle} px`);
      if (seen.liveModel && (narrow ? seen.liveModel.belowTheRows < 0 : seen.liveModel.rightOfTheWords < 0 || Math.abs(seen.liveModel.fromTheMiddle) > 1)) wrong.push(`${name}: the live voice's one model sits at ${JSON.stringify(seen.liveModel)}`);
      if (seen.liveModel && seen.underTheCall === null) wrong.push(`${name}: nothing under the live voice's rows says they can't be mixed`);
      if (seen.liveModel && !seen.dictation) wrong.push(`${name}: a live voice shows no Dictation group`);
      if (seen.outsideItsCard) wrong.push(`${name}: the live voice's model sits outside its card`);
      if (seen.cut.length) wrong.push(`${name}: cut text ${JSON.stringify(seen.cut)}`);
      if (new Set(seen.marks.map((x: number) => Math.round(x))).size > 1) wrong.push(`${name}: the three parts' marks are not in one column`);
      return seen;
    };
    const OWN = [mix("daily-calls", "Daily calls", "elevenlabs", "Eleven v4 Turbo"), mix("accurate-hearing", "Accurate hearing", "local", "Kokoro")];

    if (flags.scenes.startsWith("setup")) {
      const size = narrow ? "390" : Number(flags.width) < 1706 || Number(flags.height) < 1010 ? `${flags.width}x${flags.height}` : "wide";
      const key = async (name: string, code: number, text?: string, shift = false) => {
        await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name === " " ? "Space" : name, windowsVirtualKeyCode: code, ...(text ? { text } : {}), ...(shift ? { modifiers: 8 } : {}) });
        await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name === " " ? "Space" : name, windowsVirtualKeyCode: code, ...(shift ? { modifiers: 8 } : {}) });
        await delay(250);
      };
      const focusIs = (what: string) => page.evaluate(`document.activeElement?.matches(${JSON.stringify(what)}) ?? false`) as Promise<boolean>;
      const focusSays = () => page.evaluate(`(() => { const el = document.activeElement; return !el || el === document.body ? "nothing" : (el.getAttribute("aria-label") ?? el.textContent ?? el.tagName).trim().slice(0, 60) + (el.getAttribute("role") === "radio" ? " (radio)" : el.tagName === "INPUT" ? " (field)" : ""); })()`) as Promise<string>;
      const tabUntil = async (what: string, back = false) => {
        for (let presses = 0; presses < 40 && !(await focusIs(what)); presses++) await key("Tab", 9, undefined, back);
        return focusIs(what);
      };
      const arrive = async () => {
        await page.send("Page.navigate", { url: "about:blank" });
        await page.send("Page.navigate", { url: `${preview.previewUrl}?view=setup&skin=grok-dark&language=${flags.language}&answers=${flags.answers}` });
        await page.until(`Boolean(document.querySelector("[data-preview-ready]") && document.querySelector("[data-voice-setup-list] [data-voice-preset]"))`, 90_000);
        await delay(1500);
      };
      const PLACES = `JSON.stringify((() => {
        const top = (what) => { const el = document.querySelector(what); return el ? Math.round(el.getBoundingClientRect().top) : null; };
        return {
          head: top("#welcome-title"), firstRow: top("[data-voice-preset]"), continues: top("[data-voice-continue]"), skips: top("[data-voice-skip]"),
          continueIsDimmed: document.querySelector("[data-voice-continue]")?.disabled ?? null,
          picked: [...document.querySelectorAll('[data-voice-preset] [role="radio"][aria-checked="true"]')].map((radio) => radio.closest("[data-voice-preset]").dataset.voicePreset),
          rows: [...document.querySelectorAll("[data-voice-preset]")].map((row) => row.dataset.voicePreset),
          parts: [...document.querySelectorAll("[data-voice-part]")].map((row) => row.textContent),
          sideways: document.documentElement.scrollWidth > innerWidth,
          heights: [...new Set([...document.querySelectorAll("[data-voice-setup-list] :is([data-button-look], [data-voice-part-list], [data-voice-thinks-picker])")].map((one) => Math.round(one.getBoundingClientRect().height)))],
          barsStartAt: [...new Set([...document.querySelectorAll("[data-voice-setup-list] [role=progressbar]")].map((one) => Math.round(one.getBoundingClientRect().left)))],
          cancelsEndAt: [...new Set([...document.querySelectorAll("[data-voice-part-cancel]")].map((one) => Math.round(one.getBoundingClientRect().right)))],
          pillsEndAt: [...new Set([...document.querySelectorAll("[data-voice-setup-list] :is([data-voice-part-list], [data-voice-thinks-picker])")].map((one) => Math.round(one.getBoundingClientRect().right)))],
          marks: [...document.querySelectorAll("[data-voice-setup-list] [data-voice-thinks-picker]")].map((one) => one.querySelector("svg, img") !== one.lastElementChild),
        };
      })())`;
      const picture = async (name: string) => {
        const seen = JSON.parse(await page.evaluate(PLACES));
        report[name] = seen;
        writeFileSync(join(shots, `${name}.png`), await page.capture());
        console.log(join(shots, `${name}.png`), JSON.stringify(seen));
        if (seen.sideways) wrong.push(`${name}: the page scrolls sideways`);
        if (seen.heights.length > 1) wrong.push(`${name}: buttons and pickers are ${seen.heights.join(" and ")} px high`);
        if (!narrow && (seen.barsStartAt.length > 1 || seen.cancelsEndAt.length > 1 || seen.pillsEndAt.length > 1)) wrong.push(`${name}: bars start at ${seen.barsStartAt}, Cancel ends at ${seen.cancelsEndAt}, pickers end at ${seen.pillsEndAt}`);
        return seen;
      };
      const pick = (id: string) => press(`[data-voice-preset="${id}"] [role="radio"]`);
      const onTheNextScreen = () => page.evaluate(`!document.querySelector("[data-voice-setup-list]")`) as Promise<boolean>;
      if (flags.scenes === "setup-small") {
        await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
        putOnThisComputer([...MOONSHINE.files, ...MOONSHINE.needs.flat()]);
        await arrive();
        await picture(`parts-65--built-v6-${size}-setup-on-arrival`);
        await pick("elevenlabs");
        await press('[data-voice-part-list="hears"]');
        await press('[data-voice-part-list-row^="local/"]');
        const small = await picture(`parts-69--built-v6-${size}-setup-change-open`);
        const inView = JSON.parse(await page.evaluate(`JSON.stringify(["[data-voice-continue]", "[data-voice-skip]", "[data-voice-unsaved] input"].map((what) => { const r = document.querySelector(what).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 60; }))`));
        report.inViewAtThisSize = inView;
        if (inView.includes(false) || small.sideways) wrong.push(`at ${size} Continue, Skip for now and the name field are in view: ${JSON.stringify(inView)}`);
      } else if (flags.scenes === "setup-keys") {
        await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
        putOnThisComputer([...MOONSHINE.files, ...MOONSHINE.needs.flat()]);
        await arrive();
        const walked: Record<string, string> = {};
        await tabUntil('[data-voice-setup-list] [role="radio"]');
        walked.arrive = await focusSays();
        for (let downs = 0; downs < 20 && !(await focusIs('[data-voice-preset="elevenlabs"] [role="radio"]')); downs++) await key("ArrowDown", 40);
        await key("Enter", 13, "\r");
        walked.pick = await focusSays();
        await tabUntil('[data-voice-part-list="hears"]');
        await key("Enter", 13, "\r");
        await key("Home", 36);
        await key("Enter", 13, "\r");
        await delay(600);
        walked.changeAPart = await focusSays();
        await tabUntil("[data-voice-unsaved] input", true);
        walked.name = await focusSays();
        await page.send("Input.insertText", { text: " for the car" });
        await key("Enter", 13, "\r");
        await delay(1500);
        walked.save = await focusSays();
        await tabUntil("[data-voice-continue]");
        walked.beforeContinue = await focusSays();
        await picture(`f1--built-v6-${size}-keyboard-only-before-continue`);
        await key("Enter", 13, "\r");
        await delay(1500);
        const used = await api("GET", "/api/voice/presets") as VoicePresets;
        report.keyboardOnly = { walked, wentOn: await onTheNextScreen(), inUse: used.own.find(({ id }) => id === used.inUse)?.name ?? used.inUse };
        if (Object.values(walked).includes("nothing") || !(await onTheNextScreen()) || !String((report.keyboardOnly as { inUse: unknown }).inUse).endsWith("for the car")) wrong.push(`by keyboard only: ${JSON.stringify(report.keyboardOnly)}`);
      } else if (flags.scenes === "setup-two-keys") {
        await arrive();
        await pick("elevenlabs");
        await press('[data-voice-part-list="speaks"]');
        await press('[data-voice-part-list-row="deepgram"]');
        await press("[data-voice-draft-save]");
        await delay(1500);
        await page.evaluate(`document.querySelector("[data-voice-setup-key-of]")?.scrollIntoView({ block: "center" })`);
        await delay(400);
        const twoKeys = await picture(`f1--built-v6-${size}-two-services-keys-after-save`);
        const whose = JSON.parse(await page.evaluate(`JSON.stringify([...document.querySelectorAll("[data-voice-setup-key-of]")].map((one) => one.textContent))`));
        report.keyFieldsSay = whose;
        if (whose.length !== 2 || new Set(whose).size !== 2 || !twoKeys.continueIsDimmed) wrong.push(`a saved preset of two services without keys shows ${JSON.stringify({ whose, continueIsDimmed: twoKeys.continueIsDimmed })}`);
      } else if (flags.scenes === "setup-download") {
        now = scene({ signedIn: false });
        await arrive();
        await pick("computer");
        const noAi = await picture(`f1--built-v6-${size}-no-ai-signed-in`);
        if (!noAi.continueIsDimmed) wrong.push("Continue is live with no AI signed in");

        now = scene({ downloading: true });
        await arrive();
        await pick("computer");
        const running = await picture(`parts-71--built-v6-${size}-setup-download-running`);
        if (running.continueIsDimmed) wrong.push("Continue is dimmed while a download runs");
        if (running.marks.includes(false)) wrong.push("with a download running, what thinks shows without its logo");
        await press("[data-voice-skip]");
        await delay(1200);
        report.skipWithADownloadRunning = { wentOn: await onTheNextScreen(), inUse: now.inUse, stillDownloading: now.downloading, halfFilesLeft };
        if (!(await onTheNextScreen()) || now.inUse !== null || now.downloading || halfFilesLeft !== 0) wrong.push(`Skip with a download running left ${JSON.stringify(report.skipWithADownloadRunning)}`);
        writeFileSync(join(shots, `f1--built-v6-${size}-after-skip-with-a-download-running.png`), await page.capture());
      } else {
        await arrive();
        const arrived = await picture(`parts-65--built-v6-${size}-setup-on-arrival`);
        if (arrived.picked.length || !arrived.continueIsDimmed || arrived.skips === null) wrong.push(`on arrival the step shows ${JSON.stringify(arrived)}`);
        await pick("computer");
        const ready = await picture(`parts-66--built-v6-${size}-setup-choice-ready`);
        if (ready.continueIsDimmed) wrong.push("Continue is dimmed with On this computer picked");
        await pick("elevenlabs");
        const noKey = await picture(`parts-67--built-v6-${size}-setup-service-with-its-key`);
        if (!noKey.continueIsDimmed) wrong.push("Continue is live for a service without its key");
        await pick("gemini");
        await picture(`parts-68--built-v6-${size}-setup-live-voice`);

        await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
        putOnThisComputer([...MOONSHINE.files, ...MOONSHINE.needs.flat()]);
        await arrive();
        await pick("elevenlabs");
        await press('[data-voice-part-list="hears"]');
        await press('[data-voice-part-list-row^="local/"]');
        const changed = await picture(`parts-69--built-v6-${size}-setup-change-open-not-saved`);
        if (!changed.continueIsDimmed || !(await page.evaluate(`Boolean(document.querySelector("[data-voice-unsaved] input"))`))) wrong.push(`after a change the step shows ${JSON.stringify(changed)}`);
        await press("[data-voice-draft-save]");
        await delay(1500);
        const saved = await picture(`parts-70--built-v6-${size}-setup-after-save`);
        const under = saved.rows[saved.rows.indexOf("elevenlabs") + 1];
        if (saved.picked.length !== 1 || saved.picked[0] !== under || under === "deepgram") wrong.push(`after Save the step shows ${JSON.stringify(saved)}`);

        await pick("computer");
        await press('[data-voice-part-list="speaks"]');
        await press('[data-voice-part-list-row="deepgram"]');
        await press("[data-voice-draft-save]");
        await delay(1500);
        const needsKey = await picture(`f1--built-v6-${size}-part-needs-a-key-after-save`);
        if (!needsKey.continueIsDimmed || !(await page.evaluate(`Boolean(document.querySelector("[data-voice-key='deepgram'] input")) && !document.querySelector("[data-voice-setup-parts] [role='alert']")`))) wrong.push(`a saved preset whose Speaks has no key shows ${JSON.stringify(needsKey)}`);

        await pick("elevenlabs");
        await press('[data-voice-part-list="speaks"]');
        await press('[data-voice-part-list-row^="local/"]');
        await press("[data-voice-draft-save]");
        await delay(1500);
        const speaksHere = await picture(`f1--built-v6-${size}-speaks-on-this-computer-after-save`);
        if (speaksHere.continueIsDimmed || (await page.evaluate(`Boolean(document.querySelector("[data-voice-setup-parts] [role='alert']"))`))) wrong.push(`a saved preset that speaks on this computer shows ${JSON.stringify(speaksHere)}`);

        await pick("elevenlabs");
        await press('[data-voice-part-list="hears"]');
        await press('[data-voice-part-list-row^="local/"]');
        await picture(`f1--built-v6-${size}-before-skip-with-a-change-open`);
        const ownBefore = (await api("GET", "/api/voice/presets") as VoicePresets).own.length;
        await press("[data-voice-skip]");
        await delay(1200);
        const afterSkip = await api("GET", "/api/voice/presets") as VoicePresets;
        report.skipWithAChangeOpen = { wentOn: await onTheNextScreen(), inUse: afterSkip.inUse, savedByTheSkip: afterSkip.own.length - ownBefore };
        if (!(await onTheNextScreen()) || afterSkip.inUse !== null || afterSkip.own.length !== ownBefore) wrong.push(`Skip with a change open left ${JSON.stringify(report.skipWithAChangeOpen)}`);
        writeFileSync(join(shots, `f1--built-v6-${size}-after-skip-with-a-change-open.png`), await page.capture());

      }
    } else if (flags.scenes === "calm") {
      const size = narrow ? "390" : "wide";
      const READS = `JSON.stringify({
        head: document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-group-head]')?.textContent ?? null,
        parts: [...document.querySelectorAll("[data-voice-part]")].map((row) => row.textContent),
        program: document.querySelector("[data-voice-program-line]")?.textContent ?? null,
        warnings: document.querySelectorAll('[data-settings-block="voice-use-calls"] [data-settings-rows] [role="alert"]').length,
        buttons: [...document.querySelectorAll('[data-settings-block="voice-use-calls"] button[data-button-look]')].map((one) => one.textContent.trim()),
      })`;
      const shown = async (name: string, files: NonNullable<Scene["files"]>, inUse: boolean, removed: readonly string[] = []) => {
        now = scene({ inUse: inUse ? "computer" : null });
        now.files = files;
        await open("computer", removed);
        await save(`${name.replace("--", `--built-v7-${size}-`)}`);
        const reads = JSON.parse(await page.evaluate(READS)) as { head: string | null; parts: string[]; program: string | null; warnings: number; buttons: string[] };
        report[`${name} reads`] = reads;
        return reads;
      };
      const HALF: LocalModelState = { phase: "downloading", received: 48 * MB }, READY: LocalModelState = { phase: "ready" };
      const calm = await shown("parts-75--not-in-use-nothing-downloaded", { programLeft: PROGRAM_BYTES }, false);
      if (calm.warnings || calm.buttons.join() !== "Use for calls" || !calm.parts[0]?.includes("120 MB") || !calm.parts[2]?.includes("65 MB") || calm.program !== "What the models run on12 MB") wrong.push(`a preset nobody uses reads ${JSON.stringify(calm)}`);
      await shown("parts-05--in-use-model-downloading", { moonshine: HALF, kokoro: READY }, true);
      const failed = await shown("parts-06--in-use-download-failed", { moonshine: { phase: "failed", received: 48 * MB, offline: false }, kokoro: READY }, true);
      if (failed.buttons.join() !== "Stop using,Resume") wrong.push(`a failed download offers ${failed.buttons}`);
      const removed = await shown("parts-17--in-use-model-was-removed", { moonshine: READY }, true, ["kokoro"]);
      if (!removed.parts[2]?.includes("You removed Kokoro.") || removed.buttons.join() !== "Stop using,Download") wrong.push(`a removed model reads ${JSON.stringify(removed)}`);
      const both = await shown("f1--in-use-both-parts-missing", { programLeft: PROGRAM_BYTES }, true);
      if (both.buttons.join() !== "Stop using,Download,Download" || both.warnings !== 2) wrong.push(`both parts missing in use reads ${JSON.stringify(both)}`);
      const program = await shown("f1--in-use-program-failed", { moonshine: { phase: "failed", received: HEARS_BYTES, offline: false }, kokoro: { phase: "unfinished", received: SPEAKS_BYTES }, programLeft: MB }, true);
      if (program.program !== "What the models run onDownload failed at 11 of 12 MB.Resume" || program.buttons.join() !== "Stop using,Resume") wrong.push(`a failed download of the program reads ${JSON.stringify(program)}`);
      const removedUnused = await shown("f1--not-in-use-model-was-removed", { moonshine: READY }, false, ["kokoro"]);
      if (!removedUnused.parts[2]?.includes("You removed Kokoro.")) wrong.push(`a removed model in a preset nobody uses reads ${JSON.stringify(removedUnused)}`);
    } else if (flags.scenes === "unsaved") {
      const presets = async () => await api("GET", "/api/voice/presets") as VoicePresets;
      const unsaved = () => page.evaluate(`JSON.stringify({ name: document.querySelector("[data-voice-unsaved] input")?.value ?? null, tag: document.querySelector("[data-voice-unsaved]")?.textContent.includes("Not saved") ? "Not saved" : null, told: document.querySelector("[data-voice-save-first]")?.textContent ?? null, thinks: document.querySelector('[data-voice-part="thinks"]')?.textContent ?? null })`).then((seen) => JSON.parse(seen) as { name: string | null; tag: string | null; told: string | null; thinks: string | null });
      const changeHears = async () => {
        await press('[data-voice-part-list="hears"]');
        await press('[data-voice-part-list-row^="local/"]');
      };
      await open(null);
      const empty = await save("74-list-your-presets-empty");
      report.yourPresetsEmpty = await page.evaluate(`document.querySelector('[data-settings-block="voice-presets-own"]')?.textContent ?? null`);
      if (!report.yourPresetsEmpty) wrong.push("the list shows no Your presets group while the person has none");
      if (empty.sideways) wrong.push("the list scrolls sideways");

      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      await open("elevenlabs");
      await press('[data-voice-part-list="hears"]');
      const hearsList = await save("44-elevenlabs-hears-list-open");
      report.downloadInTheHearsList = await page.evaluate(`document.querySelector("[data-voice-part-list-download]")?.textContent ?? null`);
      if (report.downloadInTheHearsList !== "Download" || hearsList.sideways) wrong.push(`the Hears list offers a model that is not here as ${JSON.stringify(report.downloadInTheHearsList)}`);
      putOnThisComputer([...MOONSHINE.files, ...MOONSHINE.needs.flat()]);
      await open("elevenlabs");
      await press('[data-voice-part-list="hears"]');
      await press('[data-voice-part-list-row^="local/"]');
      await save("72-changed-preset-not-saved");
      const changed = await unsaved();
      report.changed = changed;
      if (!changed.name || !changed.tag) wrong.push(`after another Hears on ElevenLabs the page shows ${JSON.stringify(changed)}`);
      if ((await presets()).own.length) wrong.push("the change reached the server before Save");

      await press("[data-settings-back]");
      await save("73-changed-preset-when-leaving");
      const heldBack = await unsaved();
      report.heldOnBack = heldBack;
      if (!heldBack.told || heldBack.name !== changed.name) wrong.push(`Back with a change open leaves ${JSON.stringify(heldBack)}`);
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await delay(600);
      report.heldOnEscape = await unsaved();
      if ((report.heldOnEscape as { name: string | null }).name !== changed.name) wrong.push("Escape with a change open closed the page");

      await open("elevenlabs");
      report.afterReload = await unsaved();
      if ((report.afterReload as { name: string | null }).name !== null) wrong.push("the change was still open after the app was loaded again");

      const onASavedPresetsPage = `Boolean(document.querySelector("[data-voice-preset-delete]")) && !document.querySelector("[data-voice-unsaved]")`;
      const saveIt = async () => {
        await press("[data-voice-draft-save]");
        await page.until(onASavedPresetsPage, 60_000);
        await delay(1500);
      };
      const backToTheList = async () => {
        await press("[data-settings-back]");
        await page.until(`Boolean(document.querySelector("[data-voice-new-preset]"))`, 20_000);
        await delay(1200);
      };
      const onThePage = () => page.evaluate(`JSON.stringify({
        speaks: document.querySelector('[data-voice-part="speaks"]')?.textContent ?? null,
        addKey: Boolean(document.querySelector("[data-voice-part-add-key]")),
        callButtons: [...document.querySelectorAll('[data-voice-use="calls"] button')].map((button) => ({ says: button.textContent, pressable: !button.disabled })),
        inUse: document.querySelector('[data-voice-use="calls"]')?.textContent.includes("In use") ?? false,
      })`).then((seen) => JSON.parse(seen) as { speaks: string | null; addKey: boolean; callButtons: Array<{ says: string; pressable: boolean }>; inUse: boolean });
      const rowInTheList = (id: string) => page.evaluate(`document.querySelector('[data-voice-preset="${id}"]')?.textContent ?? null`);
      const pickAnotherModelOf = async (part: "hears" | "speaks", service: string) => {
        await press(`[data-voice-part-list="${part}"]`);
        const another = `[data-voice-part-list-row^="${service}/"]:not([aria-selected="true"])`;
        if (!await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(another)}))`)) await press(`[data-voice-part-list-row="${service}"]`);
        await press(another);
      };

      await changeHears();
      await saveIt();
      const landed = await save("72-after-save-on-the-saved-preset");
      const saved = await presets();
      report.afterSave = { inUse: saved.inUse, own: saved.own.map(({ name, parts }) => ({ name, parts })), pageTitle: landed.title };
      if (saved.own.length !== 1 || saved.own[0]!.name !== changed.name || landed.title !== changed.name) wrong.push(`after Save the server holds and the page shows ${JSON.stringify(report.afterSave)}`);
      await backToTheList();
      await save("74-list-with-own-preset-and-new-preset-row");

      await press("[data-voice-new-preset]");
      await delay(900);
      await save("72-new-preset-not-saved");
      report.newPreset = await unsaved();
      if (!(report.newPreset as { tag: string | null }).tag) wrong.push("New preset does not open as an unsaved one");
      await press("[data-voice-draft-discard]");

      await open("elevenlabs");
      await press('[data-voice-part="thinks"] button[aria-haspopup]');
      await delay(1500);
      await save("35-built-in-thinks-list-open");

      await open("elevenlabs");
      await press('[data-voice-use="calls"] button[data-button-look]');
      await delay(1500);
      const wasInUse = (await presets()).inUse;
      await pickAnotherModelOf("hears", "elevenlabs");
      const takingOver = await unsaved();
      await saveIt();
      await save("72-after-save-new-preset-in-use");
      const tookOver = await presets(), taker = tookOver.own.find(({ name }) => name === takingOver.name);
      report.takesOver = { wasInUse, inUse: tookOver.inUse, saved: taker?.id ?? null, name: takingOver.name, page: await onThePage() };
      if (wasInUse !== "elevenlabs" || !taker || tookOver.inUse !== taker.id || !(report.takesOver as { page: { inUse: boolean } }).page.inUse) wrong.push(`Save while the built-in preset was in use: ${JSON.stringify(report.takesOver)}`);
      await backToTheList();
      await page.evaluate(`document.querySelector("[data-voice-new-preset]").scrollIntoView({ block: "end" })`);
      await delay(600);
      await save("74-list-new-preset-in-use");
      if (taker && !(await rowInTheList(taker.id))?.includes("In use")) wrong.push("the list does not show the preset that took the calls as in use");

      await api("PUT", "/api/voice/presets/in-use", { id: "computer" });
      await open("local");
      await pickAnotherModelOf("hears", "elevenlabs");
      const speaksHere = await unsaved();
      await saveIt();
      await save("72-after-save-the-preset-that-speaks-here-takes-the-calls");
      const afterRefusal = await presets();
      report.callsRefused = { name: speaksHere.name, inUse: afterRefusal.inUse, own: afterRefusal.own.map(({ name }) => name), page: await onThePage() };
      const refused = report.callsRefused as { page: Awaited<ReturnType<typeof onThePage>> };
      const tookTheCalls = afterRefusal.own.find(({ name }) => name === speaksHere.name);
      if (!tookTheCalls || afterRefusal.inUse !== tookTheCalls.id || refused.page.speaks?.includes("can't speak")) wrong.push(`after Save of a preset that speaks on this computer: ${JSON.stringify(report.callsRefused)}`);
      await backToTheList();
      await page.evaluate(`document.querySelector("[data-voice-new-preset]").scrollIntoView({ block: "end" })`);
      await delay(600);
      await save("74-list-after-save-scrolled-to-its-end");

      const withoutKey = await api("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "elevenlabs" }, thinks: { by: "tako" }, speaks: { from: "deepgram" } } }) as WirePreset;
      await open(withoutKey.id);
      await save("12-part-without-its-key");
      report.partWithoutKey = { needs: withoutKey.needs, page: await onThePage() };
      const keyless = report.partWithoutKey as { page: Awaited<ReturnType<typeof onThePage>> };
      if (!keyless.page.addKey || keyless.page.callButtons.some(({ pressable }) => pressable)) wrong.push(`a part without its key: ${JSON.stringify(report.partWithoutKey)}`);

      await api("PUT", "/api/voice/presets/in-use", { id: withoutKey.id });
      await open(withoutKey.id);
      await save("12-in-use-part-without-its-key");
      report.inUsePartWithoutKey = { inUse: (await presets()).inUse, page: await onThePage() };
      const keylessInUse = (report.inUsePartWithoutKey as { page: Awaited<ReturnType<typeof onThePage>> }).page;
      if (keylessInUse.inUse || !keylessInUse.addKey || !keylessInUse.callButtons.some(({ says, pressable }) => says === "Stop using" && pressable)) wrong.push(`a preset in use whose part has no key: ${JSON.stringify(report.inUsePartWithoutKey)}`);
      await api("PUT", "/api/voice/presets/in-use", { id: "computer" });

      const { instances: engines } = await api("GET", "/api/instances") as { instances: Array<{ instanceId: string; driverKind: string }> };
      const ai = engines.find(({ driverKind }) => driverKind === "claudeAgent") ?? engines[0]!;
      const withThinks = async (name: string, thinks: unknown) => (await api("POST", "/api/voice/presets", { name, parts: { hears: { from: "elevenlabs" }, thinks, speaks: { from: "elevenlabs" } } }) as WirePreset);
      const states: Record<string, unknown> = {};
      for (const [state, name, thinks] of [
        ["model-gone", "Model gone", { by: "tako", pick: { instanceId: ai.instanceId, engine: ai.driverKind, model: "a-model-that-left" } }],
        ["ai-not-ready", "AI not ready", { by: "tako", pick: { instanceId: "an-ai-that-is-not-here", engine: "codex", model: "gpt-9" } }],
      ] as const) {
        const made = await withThinks(name, thinks);
        states[state] = made.needs;
        await open(made.id);
        await save(`75-thinks-${state}`);
      }
      await api("PATCH", "/api/config", { defaultModelSelection: { instanceId: ai.instanceId, model: "a-model-that-left" } });
      const unpicked = await withThinks("Nothing picked", { by: "tako" });
      states["nothing-picked"] = unpicked.needs;
      await open(unpicked.id);
      await save("75-thinks-nothing-picked");
      report.thinksStates = states;

      await open("local");
      await save("75-in-use-nothing-thinks-page");
      const pageInUse = await onThePage();
      await open(null);
      await save("74-in-use-nothing-thinks-list");
      report.inUseNothingThinks = { page: pageInUse, row: await rowInTheList("computer"), nothingPickedRow: await rowInTheList(unpicked.id) };
      const agree = report.inUseNothingThinks as { row: string | null; nothingPickedRow: string | null };
      if (pageInUse.inUse || agree.row?.includes("In use") || !agree.row?.includes("nothing thinks yet") || !agree.nothingPickedRow?.includes("nothing thinks yet")) wrong.push(`a preset in use in which nothing thinks: ${JSON.stringify(report.inUseNothingThinks)}`);
    } else if (realServer) {
      const useForCalls = () => press('[data-voice-use="calls"] button[data-button-look]');
      const presets = async () => await api("GET", "/api/voice/presets") as VoicePresets;
      const add = async (name: string, speaks: "local" | "deepgram") => (await api("POST", "/api/voice/presets", { name, parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: speaks } } }) as WirePreset).id;
      report.before = await presets();
      await open("local");
      await save("75-on-this-computer-before-first-use");

      await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
      await open("elevenlabs");
      await save("02-elevenlabs-key-added");
      await useForCalls();
      await delay(1500);
      const elevenLabs = await save("02-elevenlabs-in-use");
      if ((await presets()).inUse !== "elevenlabs" || elevenLabs.inUse !== 1) wrong.push(`after "Use for calls" on ElevenLabs the server holds "${(await presets()).inUse}" and the page marks ${elevenLabs.inUse} in use`);

      await api("PUT", "/api/config", { tts: { geminiKey: STAND_IN_KEYS.good } });
      await open("gemini");
      await useForCalls();
      const liveVoice = await save("32-gemini-live-in-use");
      if ((await presets()).inUse !== "gemini" || liveVoice.inUse !== 1) wrong.push(`after "Use for calls" on Gemini Live the server holds "${(await presets()).inUse}" and the page marks ${liveVoice.inUse} in use`);
      await api("PUT", "/api/config", { xai: { key: STAND_IN_KEYS.good }, openai: { key: STAND_IN_KEYS.good } });
      for (const [id, name] of [["xai", "grok"], ["openai", "openai"]] as const) {
        await open(id);
        await useForCalls();
        const other = await save(`32-${name}-live-in-use`);
        if ((await presets()).inUse !== id || other.inUse !== 1) wrong.push(`after "Use for calls" on ${id} the server holds "${(await presets()).inUse}" and the page marks ${other.inUse} in use`);
      }

      const own = await add("Accurate hearing", "local");
      await open(own);
      await save("29-own-preset-opened");
      await press("[data-voice-preset-rename]");
      await page.evaluate(`document.querySelector('[data-voice-preset-name] input').focus()`);
      await page.send("Input.insertText", { text: LONG_NAME });
      await press('[data-voice-preset-name] button[type="submit"]');
      const renamed = await save("29-own-preset-with-a-60-letter-name");
      const savedName = (await presets()).own.find(({ id }) => id === own)?.name;
      if (renamed.title !== LONG_NAME || savedName !== LONG_NAME) wrong.push(`after renaming, the page is titled "${renamed.title}" and the server holds "${savedName}"`);
      await useForCalls();
      await delay(1500);
      report.ownPresetUsed = { inUse: (await presets()).inUse, page: await save("29-own-preset-after-use-for-calls") };
      await press("[data-voice-preset-delete]");
      await page.until(`Boolean(document.querySelector("[data-voice-preset]"))`, 20_000);
      await delay(900);
      const list = await save("74-list-after-deleting-own-preset");
      const said = JSON.parse(await page.evaluate(`JSON.stringify(Object.fromEntries([...document.querySelectorAll("[data-voice-preset]")].map((row) => [row.dataset.voicePreset, row.textContent])))`)) as Record<string, string>;
      report.listSays = said;
      if (!/Key added/.test(said.elevenlabs ?? "")) wrong.push(`ElevenLabs with its key saved reads "${said.elevenlabs}" on the list`);
      if (!/ thinks, /.test(said.computer ?? "")) wrong.push(`On this computer reads "${said.computer}" on the list`);
      if (list.sideways) wrong.push("the list scrolls sideways");
      const afterDelete = await presets();
      report.afterDelete = afterDelete;
      if (afterDelete.own.length) wrong.push(`after Delete the server still holds ${JSON.stringify(afterDelete.own)}`);

      const mixed = await add("Daily calls", "deepgram");
      await open(null);
      await press(`[data-voice-preset="${mixed}"]`);
      await page.until(`Boolean(document.querySelector("[data-voice-page]"))`, 20_000);
      await delay(900);
      const needsKey = await save("12-part-needs-a-key");
      if (needsKey.title !== "Daily calls") wrong.push(`the list's row of a person's own preset opens a page titled "${needsKey.title}"`);
      if (JSON.stringify(needsKey.warnings) !== '["speaks"]') wrong.push(`a part without its key warns on ${JSON.stringify(needsKey.warnings)}`);
      if (!/Deepgram/.test(needsKey.underTheCall ?? "")) wrong.push(`under a part without its key the page says "${needsKey.underTheCall}"`);
      await press("[data-voice-part-add-key]");
      await page.evaluate(`document.querySelector('[data-voice-key="deepgram"] input').focus()`);
      await page.send("Input.insertText", { text: STAND_IN_KEYS.good });
      await press('[data-voice-key="deepgram"] [data-voice-key-save]');
      await delay(1500);
      const keyAdded = await save("12-part-after-its-key-is-added");
      if (keyAdded.warnings.length) wrong.push(`after the key is added the page still warns on ${JSON.stringify(keyAdded.warnings)}`);

      const ownLive = (await api("POST", "/api/voice/presets", { name: "Evening calls", parts: { live: "gemini" } }) as WirePreset).id;
      await api("PUT", "/api/voice/presets/in-use", { id: ownLive });
      await api("PUT", "/api/config", { tts: { geminiKey: "" } });
      await open(null);
      const withoutKey = (await save("74-list-own-preset-in-use-without-its-key")).rows.find((row: { id: string }) => row.id === ownLive);
      if (!withoutKey?.trouble || !withoutKey.says.startsWith("Hears, thinks and speaks as one model") || withoutKey.troubleBesideTheLine === narrow) wrong.push(`the list's row of a preset in use without its key reads ${JSON.stringify(withoutKey)}`);

      await open("local");
      await page.evaluate(`document.querySelector('[data-voice-use="calls"] button[data-button-look]').click()`);
      const runs = await page.until(`Boolean(document.querySelector("[data-voice-download-size]")?.textContent.includes(" of "))`, 8_000).then(() => true, () => false);
      const whileItRuns = await save("75-on-this-computer-download-running");
      report.downloadSeenRunning = runs;
      await open(null);
      const stillDownloading = (await save("74-list-on-this-computer-in-use-not-downloaded")).rows.find((row: { id: string }) => row.id === "computer");
      report.listWhileDownloading = stillDownloading;
      if (runs && whileItRuns.inUse) wrong.push(`while the download runs the page marks the preset in use: "${whileItRuns.callHead}"`);
    } else {
    now = scene({ keys: ["elevenlabs"], inUse: "elevenlabs", agent: TAKO_AGENT });
    now.voice.callService = "elevenlabs";
    await open("elevenlabs");
    const service = await save("02-elevenlabs-in-use");
    if (service.parts.length !== 3 || service.inUse !== 1) wrong.push(`the ElevenLabs preset in use shows ${JSON.stringify(service.parts.map((row: { says: string }) => row.says))}, "In use" ${service.inUse} times`);

    now = scene();
    await open("elevenlabs");
    await save("02-elevenlabs-without-its-key");

    now = scene({ keys: ["gemini"], inUse: "gemini" });
    now.voice.callService = "gemini";
    await open("gemini");
    const liveVoice = await save("32-gemini-live-in-use");
    if (!liveVoice.parts.every((row: { says: string }) => !/Gemini/.test(row.says))) wrong.push("a live voice shows a model on one of its three rows");
    now = scene({ keys: ["gemini"] });
    await open("gemini");
    await press('[data-voice-use="calls"] button[data-button-look]');
    const nowUsed = await save("32-gemini-live-after-use-for-calls");
    if (now.inUse !== "gemini" || nowUsed.inUse !== 1) wrong.push(`after "Use for calls" on Gemini Live the stand-in holds "${now.inUse}" and the page says "In use" ${nowUsed.inUse} times`);

    now = scene();
    await open("local");
    const computer = await save("75-on-this-computer-before-first-use");
    if (!/120 MB/.test(computer.parts[0]?.says) || !/65 MB/.test(computer.parts[2]?.says)) wrong.push(`before first use the parts on this computer say ${JSON.stringify(computer.parts.map((row: { says: string }) => row.says))}`);
    now = scene({ downloaded: true, inUse: "computer" });
    now.voice.callService = "local";
    await open("local");
    await save("75-on-this-computer-downloaded-in-use");
    now = scene({ canRunOnThisComputer: false });
    await open("local");
    await save("75-on-this-computer-cannot-run-here");
    now = scene({ signedIn: false, downloaded: true });
    await open("local");
    await save("75-on-this-computer-no-ai-signed-in");
    now = scene({ inUse: "computer", downloading: true });
    now.voice.callService = "local";
    await open("local");
    const whileItRuns = await save("75-on-this-computer-download-running");
    if (whileItRuns.inUse || /\d/.test(whileItRuns.callHead ?? "") || !whileItRuns.underTheCall) wrong.push(`while the download runs the call's head says "${whileItRuns.callHead}" and under it "${whileItRuns.underTheCall}"`);
    now.downloading = false;
    now.downloaded = true;
    await delay(2500);
    await save("75-on-this-computer-download-ended");
    now = scene({ inUse: "computer", downloading: true, files: { moonshine: { phase: "downloading", received: 48 * MB }, kokoro: { phase: "downloading", received: 26 * MB }, programLeft: PROGRAM_BYTES } });
    now.voice.callService = "local";
    await open("local");
    await save("75-on-this-computer-program-arriving");
    now.downloading = false;
    now.downloaded = true;
    delete now.files;
    await delay(2500);
    await save("75-on-this-computer-program-downloaded");
    const programLine = await page.evaluate(`document.querySelector("[data-voice-program-line]")?.textContent ?? null`);
    report.programLineAfterItsDownload = programLine;
    if (programLine !== "What the models run onDownloaded") wrong.push(`after its download ended the line of what the models run on says ${JSON.stringify(programLine)}`);
    for (const [id, name] of [["xai", "grok"], ["openai", "openai"]] as const) {
      now = scene({ keys: [id], inUse: id });
      now.voice.callService = id;
      await open(id);
      await save(`32-${name}-live-in-use`);
    }

    now = scene({ keys: ["elevenlabs"], downloaded: true, inUse: "daily-calls", own: OWN });
    await open("accurate-hearing");
    await save("29-own-preset-opened");
    await press("[data-voice-preset-rename]");
    await save("29-own-preset-renaming");
    await page.evaluate(`document.querySelector('[data-voice-preset-name] input').focus()`);
    await page.send("Input.insertText", { text: LONG_NAME });
    await press('[data-voice-preset-name] button[type="submit"]');
    const renamed = await save("29-own-preset-with-a-60-letter-name");
    if (renamed.title !== LONG_NAME || now.own[1]!.name !== LONG_NAME) wrong.push(`after renaming, the page is titled "${renamed.title}" and the stand-in holds "${now.own[1]!.name}"`);

    now = scene({ keys: ["elevenlabs"], own: OWN });
    await open("accurate-hearing");
    const notDownloaded = await save("29-own-preset-not-downloaded");
    if (notDownloaded.buttons.find((button: { text: string }) => button.text === notDownloaded.buttons[0].text)?.disabled) wrong.push("an own preset that still needs its download has a dimmed first button");

    now = scene({ keys: ["elevenlabs"], downloaded: true, inUse: "daily-calls", own: OWN });
    await open("daily-calls");
    await save("29-own-preset-in-use");
    await press("[data-voice-preset-delete]");
    await page.until(`Boolean(document.querySelector("[data-voice-preset]"))`, 20_000);
    await delay(900);
    const afterDelete = await save("74-list-after-deleting-the-one-in-use");
    if (now.inUse !== null || afterDelete.rows.some((row: { ownInUse: boolean }) => row.ownInUse) || afterDelete.rows.some((row: { id: string }) => row.id === "daily-calls")) wrong.push(`after deleting the preset in use the list shows ${JSON.stringify(afterDelete.rows)}`);

    for (const [name, state] of [["without-its-key", scene({ downloaded: true })], ["not-downloaded", scene({ keys: ["deepgram"] })], ["no-ai-signed-in", scene({ keys: ["deepgram"], downloaded: true, signedIn: false })]] as const) {
      now = { ...state, inUse: "with-deepgram", own: [mix("with-deepgram", "Daily calls", "deepgram", "Aura-2")] };
      await open(null);
      const row = (await save(`74-list-own-preset-in-use-${name}`)).rows.find((one: { id: string }) => one.id === "with-deepgram");
      if (!row?.trouble || !row.says.includes("Aura-2") || row.troubleBesideTheLine === narrow) wrong.push(`the list's row of a preset in use ${name} reads ${JSON.stringify(row)}`);
    }

    now = scene({ downloaded: true, own: [mix("with-deepgram", "Daily calls", "deepgram", "Aura-2")] });
    await open("with-deepgram");
    const needsKey = await save("12-part-needs-a-key");
    if (JSON.stringify(needsKey.warnings) !== '["speaks"]') wrong.push(`a part without its key says "${needsKey.parts[2]?.says}"`);
    if (!/Deepgram/.test(needsKey.underTheCall ?? "")) wrong.push(`under a part without its key the page says "${needsKey.underTheCall}"`);
    await press("[data-voice-part-add-key]");
    await save("12-part-needs-a-key-add-key-pressed");
    }

    report.errors = errors;
    if (errors.length) wrong.push(`the page threw: ${errors.join(" | ")}`);
    if (probe) report.probed = probed;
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
