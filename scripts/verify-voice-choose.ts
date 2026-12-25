import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { KeyVerdict, SpeedChoice, Voice, VoiceServiceStatus, VoiceSettings } from "../packages/shared/voice-services.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW, type PreviewRoute } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-choose-shots" },
  only: { type: "string" },
  "run-before-page": { type: "string" },
  "probe-each-state": { type: "string" },
} });
const shots = resolve(flags.out);
const only = flags.only ? new RegExp(flags.only) : null;

const MB = 1024 * 1024;
const RANGE: SpeedChoice = { kind: "range", min: 0.5, max: 1.5, step: 0.05 };
const WORDS: SpeedChoice = { kind: "words" };
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const NAMES = ["Alder", "Briar", "Cedar", "Dune", "Ember", "Fern", "Glen", "Heath", "Iris", "Juniper", "Kestrel", "Linden", "Moss", "Nettle", "Oak",
  "Pine", "Quince", "Reed", "Sage", "Thorn", "Umber", "Vale", "Wren", "Yarrow", "Zinnia", "Aspen", "Birch", "Clover", "Dahlia", "Elm"];
const LINES = ["Warm and clear", "Calm, low", "Bright", "Even and slow", "Friendly"];
const VOICES = NAMES.map((name, index) => ({ id: name.toLowerCase(), name, line: LINES[index % LINES.length], sampleUrl: SILENCE }));

type Agent = { kind: "tako" } | { kind: "own"; id: string };
interface Scene {
  services: VoiceServiceStatus[];
  voice: VoiceSettings;
  local: { available: boolean; size: number; model: { phase: "missing" | "ready" } | { phase: "downloading" | "unfinished" | "failed"; received: number; total: number }; speeds: SpeedChoice; voices: Voice[]; defaultVoice: string };
  agents: { agents: Array<{ id: string; name: string }>; tako: "none" | "added" | "deleted"; inUse: Agent | null };
  verdict: KeyVerdict;
  checkMs: number;
  lacks: string[];
}

const service = (id: VoiceServiceStatus["id"], calls: boolean, dictation: boolean, configured = false, speeds: SpeedChoice = RANGE): VoiceServiceStatus =>
  ({ id, calls, dictation, configured, ...(configured ? { last4: "9f2c" } : {}), speeds });

function scene(change: Partial<Scene> & { configured?: readonly string[] } = {}): Scene {
  const configured = change.configured ?? [];
  const has = (id: string) => configured.includes(id);
  return {
    services: [
      service("deepgram", true, true, has("deepgram")), service("gemini", true, false, has("gemini"), WORDS), service("elevenlabs", true, true, has("elevenlabs")),
      service("openai", true, true, has("openai"), WORDS), service("xai", true, false, has("xai")), service("groq", false, true, has("groq")),
      service("assemblyai", false, true, has("assemblyai")), service("sarvam", false, true), service("soniox", false, true), service("own-server", false, true),
    ],
    voice: { callService: has("deepgram") ? "deepgram" : null, dictationService: has("deepgram") ? "deepgram" : null, language: "auto", readTypedReplies: true, idleMinutes: 5, ownServerUrl: "", ownServerModel: "" } as VoiceSettings,
    local: { available: true, size: 185 * MB, model: { phase: "missing" }, speeds: { kind: "range", min: 0.7, max: 1.4, step: 0.05 }, voices: [{ id: "bm_george", name: "George", languages: ["en"] }], defaultVoice: "bm_george" },
    agents: { agents: ["Front desk", "Booking helper", "Order status", "Night line", "Survey caller"].map((name) => ({ id: name.toLowerCase().replace(" ", "-"), name })), tako: "none", inUse: null },
    verdict: { ok: true },
    checkMs: 0,
    lacks: [],
    ...change,
  };
}

let now = scene();
const DOWNLOADING = { phase: "downloading", received: 74 * MB, total: 185 * MB } as const;
const CUT_SHORT = { phase: "unfinished", received: 74 * MB, total: 185 * MB } as const;

const fixture = await launchVerificationServer();
const closers: Array<() => Promise<void>> = [];
const answer = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const bodyOf = async (req: IncomingMessage): Promise<any> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
};
const found = (id: string | undefined) => now.services.find((one) => one.id === id);

const standIn: PreviewRoute[] = [
  { path: "/__voice/settings", handler: (_req, res) => answer(res, 200, now.voice) },
  { path: "/api/voice/services", method: "GET", handler: (_req, res) => answer(res, 200, { services: now.services }) },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/voices$/, method: "GET", handler: (_req, res, match) => (found(match?.[1])?.configured ? answer(res, 200, { voices: VOICES }) : answer(res, 409, { error: "nothing-set-up" })) },
  { path: /^\/api\/voice\/services\/([a-z-]+)\/check$/, method: "POST", handler: async (_req, res, match) => {
    await delay(now.checkMs);
    const checked = found(match?.[1]);
    if (now.verdict.ok && checked) Object.assign(checked, { configured: true, last4: "9f2c" });
    answer(res, 200, now.verdict);
  } },
  { path: "/api/voice/settings", method: "PATCH", handler: async (req, res) => { now.voice = { ...now.voice, ...(await bodyOf(req)) }; answer(res, 200, { voice: now.voice }); } },
  { path: "/api/voice/local", method: "GET", handler: (_req, res) => answer(res, 200, now.local) },
  { path: "/api/voice/local/prepare", method: "POST", handler: (_req, res) => { now.local.model = DOWNLOADING; answer(res, 202, { model: now.local.model }); } },
  { path: "/api/voice/local/cancel", method: "POST", handler: (_req, res) => { if (now.local.model.phase !== "ready") now.local.model = { phase: "missing" }; answer(res, 200, { model: now.local.model }); } },
  { path: "/api/voice/local", method: "DELETE", handler: (_req, res) => {
    if (now.local.model.phase === "downloading") return answer(res, 409, { error: "The voice is still downloading.", model: now.local.model });
    now.local.model = { phase: "missing" };
    answer(res, 200, { model: now.local.model });
  } },
  { path: "/api/voice/services/elevenlabs/agents", method: "GET", handler: (_req, res) => answer(res, 200, now.agents) },
  { path: "/api/voice/services/elevenlabs/agent", method: "POST", handler: async (req, res) => {
    const { agent } = await bodyOf(req) as { agent: Agent | null };
    if (agent?.kind === "own" && now.lacks.length) return answer(res, 409, { error: "agent cannot take calls", lacks: now.lacks });
    now.agents = { ...now.agents, inUse: agent, ...(agent?.kind === "tako" ? { tako: "added" as const } : {}) };
    now.voice = { ...now.voice, callService: agent ? "elevenlabs" : "deepgram" };
    answer(res, 200, now.agents);
  } },
  { path: "/api/voice/services/elevenlabs/agent", method: "DELETE", handler: (_req, res) => {
    now.agents = { ...now.agents, tako: "none", inUse: now.agents.inUse?.kind === "tako" ? null : now.agents.inUse };
    answer(res, 200, now.agents);
  } },
];

const WINDOW = { width: 1706, height: 1010, deviceScaleFactor: 1.5, mobile: false };
const report: Record<string, unknown> = {};

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("PATCH", "/api/config", { language: "en" });
  const { bot } = await api("POST", "/api/bots", { name: "Nova", greeting: false });
  await api("PATCH", `/api/bots/${bot.id}`, { color: "purple", voices: { deepgram: "ember" }, voiceSpeed: "1" });
  const preview = await mountPreview(fixture, { entry: "/scripts/testing/voice-choose-preview.tsx", route: "/__voice-choose.html", title: "Voice", logLevel: "warn", hmr: false, extraRoutes: standIn });
  closers.push(preview.close);
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-choose-chrome-"));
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

    const open = async (view: string, ready: string) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?view=${view}&bot=Nova&skin=grok-dark` });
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
    const SETUP = `({ list: box(document.querySelector("[data-voice-setup-list]")), button: box(document.querySelector("[data-voice-continue], [data-voice-skip]")), rowButtons: [...document.querySelectorAll("[data-voice-setup-list] .ui-button:not([data-voice-local-clear])")].map(box),
      searchBoxes: document.querySelectorAll('input[type="search"], [role="searchbox"]').length, grid: (() => { const grid = document.querySelector("[data-voice-grid]"); return grid ? { ...box(grid), scrollbar: getComputedStyle(grid).scrollbarWidth, voices: grid.querySelectorAll("[data-voice]").length } : null; })() })`;
    const SLIDER = `(() => { const slider = document.querySelector("[data-speed-slider]"); if (!slider) return null; return { bar: box(slider.firstElementChild), knob: box(slider.querySelector("[data-speed-knob]")), dots: slider.querySelectorAll("[data-speed-dot]").length, value: slider.querySelector("[data-speed-value]").textContent }; })()`;
    const PAGE = `({ title: document.querySelector(".settings-pane-title")?.textContent, buttons: [...document.querySelectorAll(".settings-pane .ui-button")].map((el) => ({ text: el.textContent.trim(), ...box(el) })), headings: [...document.querySelectorAll("[data-settings-heading]")].map((el) => el.textContent), texts: (() => {
      const ownWords = (el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim());
      const lines = (el) => { const range = document.createRange(); range.selectNodeContents(el); const tops = [...range.getClientRects()].filter((one) => one.width > 0).map((one) => one.top).sort((a, b) => a - b); return tops.filter((top, at) => at === 0 || top - tops[at - 1] > 6).length; };
      const said = [...document.querySelectorAll(".settings-pane *")].filter((el) => ownWords(el) && el.getClientRects().length);
      return { wraps: said.filter((el) => lines(el) > 1).map((el) => el.textContent.trim().slice(0, 90)), cut: said.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible").map((el) => el.textContent.trim().slice(0, 90)) };
    })(), dialog: box(document.querySelector(".settings-dialog")), windowButtons: document.querySelectorAll("[data-window-buttons] button").length })`;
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
    const wanted = (name: string) => !only || only.test(name);

    if (wanted("setup")) {
      now = scene();
      await open("setup", "[data-voice-setup-list]");
      await save("choose-01-setup-offer", SETUP);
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
      now.voice = { ...now.voice, callService: null, dictationService: null };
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
      await page.evaluate(`document.querySelector("[data-settings-scroll]").scrollTop = 99999`);
      await delay(500);
      await save("choose-71-voice-more-rows", PAGE);
      await press("[data-voice-add]");
      await save("choose-67-add-a-service", PAGE);
      await press('[data-voice-service="gemini"]');
      await save("choose-68-add-key", PAGE);
      now.verdict = { ok: false, reason: "refused" };
      await type('[data-voice-key="gemini"] input', "stand-in-key-not-real");
      await press('[data-voice-key="gemini"] [data-voice-key-save]');
      await save("choose-68b-key-refused", PAGE);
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
      await press('[data-voice-use="calls"] .ui-button');
      await delay(600);
      await save("choose-82-elevenlabs-calls-on", PAGE);
      await press("[data-voice-agent-remove]");
      await save("choose-83-remove-agent-asks");
      await press('[role="dialog"] button, [role="alertdialog"] button', "Cancel");
      await press('[data-voice-use="calls"] .ui-button', "Stop using");
      now.lacks = ["public", "job-tool"];
      await press('[data-voice-agent="front-desk"] [role="radio"]');
      await press('[data-voice-use="calls"] .ui-button');
      await delay(600);
      await save("choose-84-agent-cannot-take-calls", PAGE);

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

    if (wanted("bot")) {
      now = scene({ configured: ["deepgram"] });
      await open("bot", '[data-panel-tab="advanced"]');
      await press('[data-panel-tab="advanced"]');
      await page.until(`Boolean(document.querySelector("[data-speed-slider]"))`, 30_000);
      await delay(600);
      await save("choose-44-bot-voice", `({ slider: ${SLIDER}, rows: [...document.querySelectorAll("[data-panel-row]")].map((el) => el.dataset.panelRow), hear: Boolean(document.querySelector("[data-voice-hear]")) })`);
      const rowsBelow = `JSON.stringify(["speed", "language"].map((row) => document.querySelector('[data-panel-row="' + row + '"]').getBoundingClientRect().top))`;
      const closed = await page.evaluate(rowsBelow);
      await press("[data-voice-open]");
      await save("choose-49-bot-voice-open", SETUP);
      report.voiceListLiesOver = { closed, open: await page.evaluate(rowsBelow), panel: await measure(`box(document.querySelector("[data-voice-panel]"))`) };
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
    report.errors = errors;
  } finally {
    await page.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  const wrong: string[] = [...(report.errors as string[] ?? [])];
  for (const [name, seen] of Object.entries(report) as Array<[string, any]>) {
    if (seen?.list && (seen.list.height !== 362 || seen.button?.top !== 790)) wrong.push(`${name}: the list is ${seen.list.height} px high and the bottom button is at ${seen.button?.top}`);
    if (seen?.list && new Set(seen.rowButtons.map((button: { right: number }) => button.right)).size > 1) wrong.push(`${name}: the row buttons end at different places`);
    for (const part of [seen, seen?.setup]) {
      if (part?.searchBoxes) wrong.push(`${name}: a search box`);
      if (part?.grid && part.grid.scrollbar !== "none") wrong.push(`${name}: the voices show a scroll bar`);
    }
    if (seen?.slider && (seen.slider.bar.height !== 16 || seen.slider.knob.width !== 14 || seen.slider.knob.height !== 14)) wrong.push(`${name}: the slider's bar is ${seen.slider.bar.height} px and its knob ${seen.slider.knob.width} px`);
  }
  const cleared = report.cutShortCleared as { server: string; page: string } | undefined;
  if (cleared && (cleared.server !== "missing" || cleared.page !== "missing")) wrong.push(`clearing a download cut short left the server at "${cleared.server}" and the page at "${cleared.page}"`);
  const liesOver = report.voiceListLiesOver as { closed: string; open: string } | undefined;
  if (liesOver && liesOver.closed !== liesOver.open) wrong.push(`opening the bot's voice list moved the rows below it from ${liesOver.closed} to ${liesOver.open}`);
  const setupCleared = report.setupCutShortCleared as { server: string } | undefined;
  if (setupCleared && setupCleared.server !== "missing") wrong.push(`clearing a download cut short in first setup left the server at "${setupCleared.server}"`);
  report.wrong = wrong;
  writeFileSync(join(shots, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  for (const close of closers) await close().catch(() => {});
  await fixture.close();
}
