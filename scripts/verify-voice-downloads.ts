import { closeSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { ModelFile } from "../apps/server/local-voice/models.ts";
import { KOKORO, MOONSHINE, PHONON, TINYASR, type LocalModel } from "../apps/server/local-voice/shelf.ts";
import type { WirePreset } from "../packages/shared/voice-presets.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "../apps/server/testing/claude-on-calls.ts";
import { launchVerificationServer } from "./control-tako.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { fixtureApi, mountPreview, NO_HOT_RELOAD_IN_A_PREVIEW } from "./testing/preview-fixture.ts";

const { values: flags } = parseArgs({ options: {
  out: { type: "string", default: "voice-downloads-shots" },
  width: { type: "string", default: "1706" }, height: { type: "string", default: "1010" },
  "run-before-page": { type: "string" }, scenes: { type: "string", default: "languages,downloads" },
} });
const shots = resolve(flags.out);
const PAGE_LEFT_BEFORE_THE_ANSWER = "Invalid InterceptionId";
const narrow = Number(flags.width) < 600;
const WINDOW = narrow ? { width: Number(flags.width), height: 844, deviceScaleFactor: 2, mobile: true } : { width: Number(flags.width), height: Number(flags.height), deviceScaleFactor: 1.5, mobile: false };
const listRow = (name: string, about: string, size: string) => (narrow ? `${name}${size}${about}` : `${name}${about}${size}`);
const report: Record<string, unknown> = {};
const wrong: string[] = [];

const modelDir = mkdtempSync(join(tmpdir(), "tako-voice-downloads-models-"));
const emptyFileOf = (relative: string, bytes: number) => {
  const place = join(modelDir, relative);
  mkdirSync(dirname(place), { recursive: true });
  const file = openSync(place, "w");
  ftruncateSync(file, bytes);
  closeSync(file);
};
const asInstalled = (file: ModelFile) => { for (const kept of file.unzipsTo ? [file.unzipsTo] : file.keepFromArchive ?? [file]) emptyFileOf(kept.path, kept.bytes); };
const allOf = (files: readonly ModelFile[]) => files.forEach(asInstalled);
const sizeOf = (files: readonly ModelFile[]) => files.reduce((sum, { bytes }) => sum + bytes, 0);
const SPEAKS_HERE = PHONON.needs.every((files) => files.length > 0) ? PHONON : KOKORO;
const languageFile = (code: string): LocalModel => TINYASR.find(({ languages }) => languages[0] === code)!;
const ENGLISH = languageFile("en"), VIETNAMESE = languageFile("vi");
const languagesInOneFile = ({ languages }: LocalModel) => new Intl.ListFormat("en", { type: "unit", style: "short" }).format(languages.map((code) => new Intl.DisplayNames("en", { type: "language" }).of(code)!));
const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);

process.env.TAKO_TEST_SERVER_ENTRY = fileURLToPath(new URL("./testing/server-on-this-computer-only.ts", import.meta.url));
const elevenLabs = await startElevenLabsStandIn();
const savedKeyCheck = createServer((req, res) => {
  void fetch(`${elevenLabs.env.TAKO_ELEVENLABS_CALLS_API}${req.url}`, { headers: { "xi-api-key": String(req.headers["xi-api-key"]) } })
    .then(async (found) => { res.writeHead(found.status, { "content-type": "application/json" }); res.end(await found.text()); });
});
await new Promise<void>((listening) => savedKeyCheck.listen(0, "127.0.0.1", listening));
const fixture = await launchVerificationServer({
  ...process.env, ...CLAUDE_THAT_USES_A_CALLS_FUNCTIONS, ...elevenLabs.env, TAKO_ELEVENLABS_API: `http://127.0.0.1:${(savedKeyCheck.address() as AddressInfo).port}`, TAKO_VOICE_MODELS_DIR: modelDir,
});

try {
  const api = fixtureApi(fixture.info.url, { headers: { origin: fixture.info.url } });
  await api("PUT", "/api/config", { tts: { key: STAND_IN_KEYS.good } });
  const own: WirePreset = await api("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "local", model: MOONSHINE.id }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } } });
  const preview = await mountPreview(fixture, {
    entry: "/scripts/testing/voice-preset-preview.tsx", route: "/__voice-downloads.html", title: "Voice", logLevel: "warn", hmr: false,
    extraRoutes: [{ path: "/__voice/settings", handler: async (_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify((await api("GET", "/api/config")).voice)); } }],
  });
  mkdirSync(shots, { recursive: true });
  const profile = mkdtempSync(join(tmpdir(), "tako-voice-downloads-chrome-"));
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
    const refused: string[] = [];
    page.on("Network.responseReceived", ({ response }) => { if (response.status >= 400) refused.push(`${response.status} ${response.url}`); });
    await page.send("Network.enable");

    let moonshineInsteadOfTheServers: Record<string, unknown> | null = null;
    let vietnameseComes = false;
    let comesNow: readonly string[] = [];
    let wholeVoiceInsteadOfTheServers: Record<string, unknown> | null = null;
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/voice/local" }] });
    page.on("Fetch.requestPaused", ({ requestId, request }) => {
      void (async () => {
        if ((!moonshineInsteadOfTheServers && !vietnameseComes && comesNow.length === 0) || request.method !== "GET") return page.send("Fetch.continueRequest", { requestId });
        const real = await api("GET", "/api/voice/local");
        const shown = { ...real, model: wholeVoiceInsteadOfTheServers ?? real.model, models: real.models.map((model: { id: string }) => (model.id === MOONSHINE.id ? { ...model, ...moonshineInsteadOfTheServers } : comesNow.includes(model.id) ? { ...model, state: { phase: "downloading", received: 0 } } : model.id === VIETNAMESE.id && vietnameseComes ? { ...model, state: { phase: "downloading", received: 12_000_000 } } : model)) };
        await page.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify(shown)).toString("base64") });
      })().catch((error: Error) => { if (!error.message.includes(PAGE_LEFT_BEFORE_THE_ANSWER)) throw error; });
    });

    const open = async (preset?: string) => {
      await page.send("Page.navigate", { url: "about:blank" });
      await page.send("Page.navigate", { url: `${preview.previewUrl}?skin=grok-dark&language=en${preset ? `&preset=${preset}` : ""}` });
      await page.until(`Boolean(document.querySelector("[data-preview-ready]") && document.querySelector(${JSON.stringify(preset ? "[data-voice-part]" : "[data-voice-files-open]")}))`, 240_000).catch(async (error) => {
        const loaded = await page.evaluate("`${performance.getEntriesByType('resource').length} files loaded, the page says: ${document.body?.innerText.slice(0, 300)}`");
        throw new Error([error.message, loaded, ...errors, ...refused].join("\n"));
      });
      await delay(1500);
    };
    const press = async (selector: string) => {
      const pressed = await page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
      if (!pressed) throw new Error(`nothing to press: ${selector}`);
      await delay(900);
    };
    const SEEN = `JSON.stringify({
      parts: [...document.querySelectorAll("[data-voice-part]")].map((part) => part.textContent),
      partHeights: [...document.querySelectorAll("[data-voice-part]")].map((part) => Math.round(part.getBoundingClientRect().height)),
      underTheCall: document.querySelector("[data-voice-calls-wait]")?.textContent ?? null,
      programLine: document.querySelector("[data-voice-program-line]")?.textContent ?? null,
      warnsInHears: Boolean(document.querySelector('[data-voice-part="hears"] [role="alert"]')),
      head: (() => {
        const buttons = document.querySelector('[data-voice-use="calls"] [data-voice-use-buttons]'), card = document.querySelector('[data-settings-block="voice-use-calls"] [data-rows]');
        if (!buttons || !card) return null;
        const edge = card.getBoundingClientRect(), last = buttons.lastElementChild.getBoundingClientRect();
        return {
          cardStartsAt: Math.round(edge.top + scrollY), lastButtonEndsAt: Math.round(last.right), lastButtonIs: Math.round(last.width),
          sticksOut: [...document.querySelectorAll('[data-settings-block="voice-use-calls"] [data-settings-group-head] *')].filter((el) => el.getClientRects().length > 0 && (el.getBoundingClientRect().right > edge.right + 0.5 || el.getBoundingClientRect().left < edge.left - 0.5)).map((el) => el.textContent.trim().slice(0, 60)),
        };
      })(),
      presets: [...document.querySelectorAll("[data-voice-preset]")].map((row) => row.textContent),
      heads: [...document.querySelectorAll("[data-settings-group-head]")].map((head) => head.textContent),
      list: [...document.querySelectorAll("[data-voice-part-list-open]:not([data-closed]) [data-voice-part-list-row]")].map((row) => row.textContent),
      files: [...document.querySelectorAll("[data-voice-file]")].map((file) => file.textContent),
      total: document.querySelector("[data-voice-files-total]")?.textContent ?? null,
      filesCardStartsAt: (() => { const card = document.querySelector('[data-settings-block="voice-files"] [data-rows]'); return card ? Math.round((card.getBoundingClientRect().top + scrollY) * 2) / 2 : null; })(),
      voiceFiles: document.querySelector('[data-settings-block="voice-files"]')?.textContent ?? null,
      opener: document.querySelector("[data-voice-files-open]")?.textContent ?? null,
      sideways: document.documentElement.scrollWidth > innerWidth,
      cut: [...document.querySelectorAll("[data-voice-part] *, [data-voice-file] *, [data-voice-part-list-row] *, [data-voice-preset] *")].filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim()) && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent.trim().slice(0, 90)),
    })`;
    const save = async (name: string, mustSay: readonly string[]) => {
      const seen = JSON.parse(await page.evaluate(SEEN));
      report[name] = seen;
      writeFileSync(join(shots, `${name}.png`), await page.capture());
      console.log(join(shots, `${name}.png`));
      const all = JSON.stringify(seen);
      for (const words of mustSay) if (!all.includes(words)) wrong.push(`${name}: nothing says "${words}"`);
      if (seen.sideways) wrong.push(`${name}: the page scrolls sideways`);
      if (seen.cut.length) wrong.push(`${name}: cut off: ${seen.cut.join(" | ")}`);
      if (seen.head?.sticksOut.length) wrong.push(`${name}: past the card's edge in the head: ${seen.head.sticksOut.join(" | ")}`);
      return seen;
    };

    const hearing = megabytes(sizeOf(MOONSHINE.files)), speaking = megabytes(sizeOf(KOKORO.files)), program = megabytes(sizeOf(MOONSHINE.needs.flat()));
    const everything = hearing + speaking + program, forThePreset = hearing + program;
    const [first] = MOONSHINE.files;
    const partlyHere = Math.min(first!.bytes, Math.round(sizeOf(MOONSHINE.files) * 0.42));
    const stillToCome = megabytes(sizeOf(MOONSHINE.files) - partlyHere + sizeOf(MOONSHINE.needs.flat()));
    const keepWhatArrived = () => emptyFileOf(`${first!.path}.part`, partlyHere);
    const PROGRAM = "the program the models run on";
    const cannotStartUntil = (what: string) => `Calls can't start until ${what} downloaded.`;
    const WITHOUT_BOTH = cannotStartUntil(`Moonshine and ${PROGRAM} are`);
    const emptyTheDisk = () => { rmSync(modelDir, { recursive: true, force: true }); mkdirSync(modelDir); };

    const bytesOf = (...models: LocalModel[]) => sizeOf([...new Map(models.flatMap(({ files, needs }) => [...files, ...needs.flat()]).map((file) => [file.path, file])).values()]);
    const languages = async () => {
      const calls: WirePreset = await api("POST", "/api/voice/presets", { name: "Many languages", parts: { hears: { from: "local", model: "tinyasr" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } } });
      const sentences = languagesInOneFile(ENGLISH), programOfBoth = megabytes(bytesOf(ENGLISH, SPEAKS_HERE) - sizeOf(ENGLISH.files) - sizeOf(SPEAKS_HERE.files));
      await open();
      await save("74-voice-page", ["TinyASR hears", `${megabytes(bytesOf(ENGLISH, SPEAKS_HERE))} MB to download`]);
      await open("local");
      await save("74b-on-this-computer", [`${megabytes(sizeOf(ENGLISH.files))} MBTinyASR`, `${megabytes(sizeOf(SPEAKS_HERE.files))} MB${SPEAKS_HERE.name}`, `What the models run on${programOfBoth} MB`]);
      comesNow = [ENGLISH.id, SPEAKS_HERE.id];
      await open("computer");
      await save("74c-on-this-computer-downloading", [`What the models run onDownloading, 0 of ${programOfBoth} MB`]);
      comesNow = [];
      allOf([...ENGLISH.files, ...ENGLISH.needs.flat()]);
      await open(calls.id);
      await press('[data-voice-part-list="hears"]');
      await save("04-hears-list", [`${listRow("TinyASR", "Small, many languages", `${megabytes(sizeOf(ENGLISH.files))} MB a language`)}Downloaded`, listRow("Moonshine", "English only", `${megabytes(sizeOf(MOONSHINE.files))} MB`)]);
      vietnameseComes = true;
      await open(calls.id);
      await press('[data-voice-part-list="hears"]');
      await press('[data-voice-part-list-row="local/tinyasr"]');
      await save("09-hears-second-language", [`${sentences}${megabytes(sizeOf(ENGLISH.files))} MBDownloaded`, `Vietnamese12 of ${megabytes(sizeOf(VIETNAMESE.files))} MBCancel`, "to pick from"]);
      await press('[data-voice-part-list-row="local/tinyasr/add"]');
      await save("09b-add-a-language", ["Arabic", "Download"]);
      await page.evaluate(`[...document.querySelectorAll("[data-voice-part-list-row]")].find((row) => row.textContent.startsWith("Bashkir"))?.scrollIntoView({ block: "center" })`);
      await delay(400);
      await save("09c-add-a-language-further-down", ["Bashkir"]);
      vietnameseComes = false;
      await open("local");
      await press('[data-voice-part-list="speaks"]');
      await save("11-speaks-list", [listRow(SPEAKS_HERE.name, SPEAKS_HERE === PHONON ? "Fast and natural. English only" : "English only", `${megabytes(sizeOf(SPEAKS_HERE.files))} MB`)]);
      allOf([...VIETNAMESE.files, ...SPEAKS_HERE.files, ...SPEAKS_HERE.needs.flat()]);
      await open();
      await press("[data-voice-files-open]");
      await save("16-voice-files-languages", [`TinyASR, ${sentences}`, "TinyASR, Vietnamese", "What the models run on"]);
      await press(`[data-voice-file="${VIETNAMESE.id}"] button`);
      await delay(1200);
      const left = (await api("GET", "/api/voice/local")).models.filter((model: { state: { phase: string } }) => model.state.phase === "ready").map((model: { id: string }) => model.id);
      if (left.join() !== [ENGLISH.id, SPEAKS_HERE.id].join()) wrong.push(`after one of two languages was removed the server holds ${left.join(", ")}`);
      allOf([...SPEAKS_HERE.files, ...SPEAKS_HERE.needs.flat()]);
      await api("PUT", "/api/voice/presets/in-use", { id: "computer" });
      await open();
      await press("[data-voice-files-open]");
      await save("16e-voice-files-used-by-calls-and-dictation", [`Hears, ${megabytes(sizeOf(ENGLISH.files))} MB. Used by calls and dictation`, `Speaks, ${megabytes(sizeOf(SPEAKS_HERE.files))} MB. Used by calls`]);
      emptyTheDisk();
    };
    const downloads = async () => {
      await api("PUT", "/api/voice/presets/in-use", { id: own.id });

      await open(own.id);
      await save("17a-nothing-downloaded-yet", [`Not downloaded, ${hearing} MB.`, `The callIn use${forThePreset} MB to downloadStop using`, `What the models run on${program} MB`, WITHOUT_BOTH]);

      keepWhatArrived();
      moonshineInsteadOfTheServers = { bytesLeft: sizeOf(MOONSHINE.files) - partlyHere, state: { phase: "downloading", received: partlyHere } };
      wholeVoiceInsteadOfTheServers = { phase: "downloading", received: partlyHere, total: everything * 1_000_000 };
      await open(own.id);
      await save("05-model-downloading", [`Downloading, ${megabytes(partlyHere)} of ${hearing} MB`, "Cancel", `The callIn useStop using`, "Calls start when the download ends."]);

      allOf(MOONSHINE.files);
      moonshineInsteadOfTheServers = { bytesLeft: 0, state: { phase: "downloading", received: sizeOf(MOONSHINE.files) }, runsOn: MOONSHINE.needs.flat().map(({ path, bytes }) => ({ path, bytes, bytesLeft: Math.round(bytes * 0.75) })) };
      await open(own.id);
      await save("05b-only-the-program-still-downloading", ["HearsTurns what you say into text.Moonshine", `What the models run onDownloading, 3 of ${program} MBCancel`, `The callIn useStop using`, "Calls start when the download ends."]);
      wholeVoiceInsteadOfTheServers = null;
      moonshineInsteadOfTheServers = null;
      await open(own.id);
      await save("05c-only-the-program-missing", ["HearsTurns what you say into text.Moonshine", `What the models run on${program} MBDownload`, `The callIn use${program} MB to downloadStop using`, cannotStartUntil(`${PROGRAM} is`)]);
      emptyTheDisk();

      moonshineInsteadOfTheServers = { bytesLeft: sizeOf(MOONSHINE.files), state: { phase: "failed", received: 0, offline: false } };
      await open(own.id);
      await save("06b-model-download-failed-with-nothing-kept", [`Download failed at 0 of ${hearing} MB.`, "Try again", `The callIn use${forThePreset} MB to downloadStop using`, WITHOUT_BOTH]);

      keepWhatArrived();
      moonshineInsteadOfTheServers = { bytesLeft: sizeOf(MOONSHINE.files) - partlyHere, state: { phase: "failed", received: partlyHere, offline: false } };
      await open(own.id);
      await save("06-model-download-failed", [`Download failed at ${megabytes(partlyHere)} of ${hearing} MB.`, "Resume", `The callIn use${stillToCome} MB to downloadStop using`, WITHOUT_BOTH]);
      moonshineInsteadOfTheServers = null;

      await open(own.id);
      const stopped = await save("07-model-download-stopped", ["The download stopped at", `of ${hearing} MB`, "Resume", `The callIn use${stillToCome} MB to downloadStop using`, WITHOUT_BOTH]);
      if (stopped.warnsInHears) wrong.push("07-model-download-stopped: a download that stopped without a fault shows a warning");
      emptyTheDisk();

      await open();
      await press("[data-voice-files-open]");
      await save("16c-voice-files-nothing-downloaded", ["No models downloaded yet."]);

      allOf(MOONSHINE.needs.flat());
      await open();
      await press("[data-voice-files-open]");
      await save("16d-voice-files-only-the-program-left", [`What the models run on${program} MBRemove`, `${program} MB in total`, "Remove frees the space at once."]);

      allOf(MOONSHINE.files);
      await open(own.id);
      const downloaded = await save("08-model-downloaded", ["Moonshine", "In use"]);
      if (JSON.stringify(downloaded).includes("to download")) wrong.push("08-model-downloaded: still names something to download");
      await press('[data-voice-part-list="hears"]');
      await save("08b-model-downloaded-list-open", ["Downloaded"]);

      allOf(KOKORO.files);
      await open();
      await page.evaluate(`document.querySelector("[data-voice-files-open]").scrollIntoView({ block: "center" })`);
      await delay(500);
      await save("01-voice-page-with-voice-files", [`2 models, ${everything} MB`]);
      await press("[data-voice-files-open]");
      const files = await save("16-voice-files", [`Hears, ${hearing} MB. Used by calls`, `Speaks, ${speaking} MB`, `What the models run on${program} MB. The models need it`, `${everything} MB in total`]);
      if (files.files.length !== 3) wrong.push(`Voice files lists ${files.files.length} lines, not two models and the program`);

      await press(`[data-voice-file="${MOONSHINE.id}"] button`);
      await delay(1200);
      await save("16b-voice-files-after-the-model-in-use-was-removed", [`Speaks, ${speaking} MB`, `${speaking + program} MB in total`]);
      const stillThere = (await api("GET", "/api/voice/local")).models.map((model: { id: string; state: { phase: string } }) => `${model.id} ${model.state.phase}`);
      if (!stillThere.includes(`${MOONSHINE.id} missing`) || !stillThere.includes(`${KOKORO.id} ready`)) wrong.push(`after Remove the server holds ${stillThere.join(", ")}`);
      const inUseAfterRemove = (await api("GET", "/api/voice/presets")).inUse;
      if (inUseAfterRemove !== own.id) wrong.push(`after Remove calls use ${inUseAfterRemove}, not the preset they used before`);
      await press("[data-settings-back]");
      await press(`[data-voice-preset="${own.id}"]`);
      await delay(1200);
      await save("17-part-whose-model-was-removed", ["You removed Moonshine.", `The callIn use${hearing} MB to downloadStop using`, cannotStartUntil("Moonshine is")]);

      await api("PUT", "/api/voice/presets/in-use", { id: null });
      await open(own.id);
      await save("17b-not-used-for-calls", [`The call${hearing} MB to downloadUse for calls`]);

      const speaksHere: WirePreset = await api("POST", "/api/voice/presets", { name: "Evening calls", parts: { hears: { from: "local", model: MOONSHINE.id }, thinks: { by: "tako" }, speaks: { from: "local", model: KOKORO.id } } });
      emptyTheDisk();
      await open(speaksHere.id);
      await save("30-speaks-on-this-computer-not-downloaded", [`HearsTurns what you say into text.${hearing} MBMoonshine`, `SpeaksTurns the answers into speech.${speaking} MBKokoro`, `What the models run on${program} MB`, `The call${everything} MB to downloadUse for calls`]);
      allOf(MOONSHINE.files);
      allOf(KOKORO.files);
      allOf(MOONSHINE.needs.flat());
      await api("PUT", "/api/voice/presets/in-use", { id: speaksHere.id });
      await open(speaksHere.id);
      const ready = await save("31-speaks-on-this-computer-in-use-and-ready", ["The callIn useStop using", "Kokoro"]);
      if (JSON.stringify(ready).includes("to download") || ready.programLine) wrong.push("31-speaks-on-this-computer-in-use-and-ready: still names something to download");
      if ((await api("GET", "/api/voice/presets")).inUse !== speaksHere.id) wrong.push("calls did not take the preset that speaks on this computer");
    };
    const scenes = flags.scenes.split(",");
    if (scenes.includes("languages")) await languages();
    const languageScenes = new Set(Object.keys(report));
    if (scenes.includes("downloads")) await downloads();

    const heads = Object.entries(report).filter(([name]) => !languageScenes.has(name)).flatMap(([name, seen]) => { const head = (seen as { head?: { cardStartsAt: number; lastButtonEndsAt: number; lastButtonIs: number } | null }).head; return head ? [[name, head] as const] : []; });
    report.heads = heads;
    for (const what of ["cardStartsAt", "lastButtonEndsAt", "lastButtonIs"] as const) {
      if (new Set(heads.map(([, head]) => head[what])).size > 1) wrong.push(`the head is not the same in every state (${what}): ${heads.map(([name, head]) => `${name} ${head[what]}`).join(", ")}`);
    }

    const fileCards = Object.entries(report).flatMap(([name, seen]) => { const at = (seen as { filesCardStartsAt?: number | null }).filesCardStartsAt; return typeof at === "number" ? [[name, at] as const] : []; });
    report.filesCards = fileCards;
    if (new Set(fileCards.map(([, at]) => at)).size > 1) wrong.push(`the Voice files card does not start at one height in every state: ${fileCards.map(([name, at]) => `${name} ${at}`).join(", ")}`);

    const heights = Object.entries(report).flatMap(([name, seen]) => { const tall = (seen as { partHeights?: number[] }).partHeights?.[0]; return tall ? [[name, tall] as const] : []; });
    report.hearsRowHeights = heights;
    if (!narrow && new Set(heights.map(([, tall]) => tall)).size > 1) wrong.push(`the Hears row is not one height in every state: ${heights.map(([name, tall]) => `${name} ${tall}`).join(", ")}`);

    const triedLog = join(fixture.info.dataDir, "outside-addresses-tried.log"), hostsOfTheModels = new Set([MOONSHINE, KOKORO, PHONON, ...TINYASR].flatMap(({ files, needs }) => [...files, ...needs.flat()]).map(({ url }) => new URL(url).hostname));
    const downloadsTried = existsSync(triedLog) ? readFileSync(triedLog, "utf8").split("\n").filter((host) => hostsOfTheModels.has(host)) : [];
    if (downloadsTried.length) wrong.push(`a download started though nobody asked for one: ${downloadsTried.join(", ")}`);

    report.errors = errors;
    if (errors.length) wrong.push(`the page threw: ${errors.join(" | ")}`);
  } finally {
    await page.close();
    await preview.close();
    rmSync(profile, { recursive: true, force: true });
  }
  report.wrong = wrong;
  writeFileSync(join(shots, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ wrong }, null, 2));
  if (wrong.length) process.exitCode = 1;
} finally {
  await fixture.close();
  await elevenLabs.stop().catch(() => {});
  await new Promise<void>((closed) => { savedKeyCheck.closeAllConnections(); savedKeyCheck.close(() => closed()); });
  rmSync(modelDir, { recursive: true, force: true });
}
