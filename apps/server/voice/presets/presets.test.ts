import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { Mix, PresetParts } from "../../../../packages/shared/voice-presets.ts";
import type { AppConfig } from "../../config.ts";
import type { ProviderInstance } from "../../contracts.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import type { VoiceHere } from "./models-here.ts";
import { BYTES_OF, voiceHereStandIn } from "../stand-in/voice-here.ts";
import { voiceConfigSchema } from "../config.ts";
import type { LocalHearing } from "../dictation/transcribers.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { createCallServices } from "../registry.ts";
import { createSpeakingServices } from "../speaking/registry.ts";
import { callServiceOf, choosing, picksFor, serviceKey, withoutLocalVoice } from "../settings.ts";
import { createThinkers, type Thinkers } from "../thinking/thinkers.ts";
import { thinksWithoutPick } from "../thinking/without-pick.ts";
import { createVoicePresets } from "./presets.ts";

const engine = (instanceId: string, models: Record<string, string>, more: Partial<SelectableInstance> = {}): SelectableInstance => ({
  instanceId, driverKind: "claudeAgent", snapshot: { state: "available", authenticated: true },
  models: { default: Object.keys(models)[0]!, options: Object.entries(models).map(([id, label]) => ({ id, label })) }, ...more,
});
const HOME_CLAUDE = engine("claude", { "model-usual": "Usual", "model-quick": "Quick" });

function presetsWith({ voice, engines = [HOME_CLAUDE], quickModelsUsable = true, refusedQuick = [], thinkers = { passedOn: () => [], usedNoFunctions: () => false, tryOut: async () => {} }, bundle = voiceHereStandIn(), ...keys }: Partial<AppConfig> & { engines?: SelectableInstance[]; quickModelsUsable?: boolean; refusedQuick?: string[]; thinkers?: Pick<Thinkers, "passedOn" | "usedNoFunctions" | "tryOut">; bundle?: VoiceHere } = {}) {
  let config: AppConfig = { ...keys, voice: voice ?? {} };
  return createVoicePresets({
    services: createCallServices({ elevenLabsAgent: () => null, elevenLabsToolsMade: async () => {}, env: {} }),
    speaking: createSpeakingServices({}),
    dictation: createDictationServices({ ownServer: () => ({ url: "", model: "" }), hearing: {} as LocalHearing, env: {} }),
    key: (id) => serviceKey(config, id), picks: (id) => picksFor(config, id), config: () => config, bundle: () => bundle, ownVoices: async () => undefined,
    save: async (patch) => {
      const merged = Object.entries({ ...config.voice, ...voiceConfigSchema.parse(patch) }).filter(([, value]) => value !== null);
      config = { ...config, voice: Object.fromEntries(merged) };
    },
    thinkers, engines: async () => engines, modelWithoutPick: async ([first]) => first ? thinksWithoutPick({ instanceId: first.instanceId, model: first.models.default }, { models: first.models, quickModelsUsable: () => quickModelsUsable }, new Set(refusedQuick)) : { instanceId: "", model: "" },
  });
}
const EVERY_MODEL = { hears: ["tinyasr", "moonshine"], speaks: ["phonon", "kokoro"] } as const;
const MIX: PresetParts = { hears: { from: "groq" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } };
const thinkingWith = (pick: { instanceId: string; engine: string; model: string }): PresetParts => ({ ...MIX, thinks: { by: "tako", pick } });

describe("calls that change to a model on this computer", () => {
  it("are set up with it, and nothing is left behind when the thinking model fails its try", async () => {
    let fails = true;
    const presets = presetsWith({ voice: { callPreset: "" }, thinkers: { passedOn: () => [], usedNoFunctions: () => false, tryOut: async () => { if (fails) throw new Error("no function called"); } } });
    await expect(presets.speakOnThisComputerWith("kokoro")).rejects.toThrow("no function called");
    expect(await presets.list()).toMatchObject({ inUse: null, own: [] });
    fails = false;
    await presets.speakOnThisComputerWith("kokoro");
    const { inUse, own } = await presets.list();
    expect(own).toMatchObject([{ id: inUse, parts: { speaks: { from: "local", model: "kokoro" } } }]);
  });
});

describe("the names of saved presets", () => {
  it("adds 2, then 3, to a name that exists, and lets a preset keep its own", async () => {
    const presets = presetsWith();
    const names = [];
    for (let count = 0; count < 3; count += 1) names.push((await presets.add({ name: "Daily calls", parts: MIX })).name);
    expect(names).toEqual(["Daily calls", "Daily calls 2", "Daily calls 3"]);
    const { id } = await presets.add({ name: "Evening", parts: MIX });
    expect((await presets.change(id, { name: "Evening" })).name).toBe("Evening");
    expect((await presets.change(id, { name: "Daily calls" })).name).toBe("Daily calls 4");
  });

  it("shortens the longest name so that its number fits", async () => {
    const presets = presetsWith(), longest = "n".repeat(200);
    await presets.add({ name: longest, parts: MIX });
    expect((await presets.add({ name: longest, parts: MIX })).name).toBe(`${"n".repeat(198)} 2`);
    const { id } = await presets.add({ name: "Short", parts: MIX });
    expect((await presets.change(id, { name: longest })).name).toBe(`${"n".repeat(198)} 3`);
  });
});

describe("deleting the preset calls use", () => {
  const whollyOn: PresetParts = { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } };
  const keys = { tts: { geminiKey: "k", deepgramKey: "k" } };

  it.each([["a service's own call", whollyOn], ["a live voice", { live: "xai" }]] as const)("leaves none in use, also when Gemini held calls before and still has its key: %s", async (_what, parts) => {
    const presets = presetsWith(keys);
    await presets.use("gemini");
    const { id } = await presets.add({ name: "Mine", parts });
    expect((await presets.use(id)).inUse).toBe(id);
    expect(await presets.remove(id)).toMatchObject({ inUse: null, own: [] });
  });

  it("leaves none in use where the choice outlived the preset", async () => {
    for (const voice of [{ callPreset: "gone" }, { callPreset: "gone", callService: "gemini" }] as const) expect((await presetsWith({ ...keys, voice }).list()).inUse).toBeNull();
  });
});

describe("what a preset still needs", () => {
  it("lists every missing key once, beside a missing AI", async () => {
    const parts: PresetParts = { hears: { from: "elevenlabs" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } };
    expect((await presetsWith({ engines: [] }).add({ name: "Mine", parts })).needs).toEqual([{ kind: "key", service: "elevenlabs" }, { kind: "engine", why: "none-signed-in" }]);
    expect((await presetsWith({ engines: [] }).add({ name: "Mine", parts: MIX })).needs).toEqual([{ kind: "key", service: "groq" }, { kind: "key", service: "elevenlabs" }, { kind: "engine", why: "none-signed-in" }]);
    expect((await presetsWith({ groq: { key: "k" }, tts: { key: "k" } }).add({ name: "Mine", parts: MIX })).needs).toEqual([]);
  });

  it("asks for an agent only where ElevenLabs holds the call", async () => {
    const presets = presetsWith({ groq: { key: "k" }, tts: { key: "k" } });
    expect((await presets.list()).builtIn.find(({ id }) => id === "elevenlabs")).toMatchObject({ runs: "on-the-service", needs: [{ kind: "agent" }] });
    expect(await presets.add({ name: "Mine", parts: MIX })).toMatchObject({ runs: "in-tako", needs: [] });
  });

  it("lets calls use a person's own preset that speaks with the voice on this computer, as soon as its model is here", async () => {
    const presets = presetsWith({ groq: { key: "k" }, bundle: voiceHereStandIn({ states: { kokoro: { phase: "ready" } }, programBytesLeft: 0 }) });
    const mine = await presets.add({ name: "Mine", parts: { ...MIX, speaks: { from: "local" } } });
    expect(mine.needs).toEqual([]);
    expect((await presets.use(mine.id)).inUse).toBe(mine.id);
  });

  it("asks for what each model on this computer still has to download until that model is here, and for the program they run on once", async () => {
    const downloads = async (bundle: VoiceHere, parts?: PresetParts) => {
      const presets = presetsWith({ groq: { key: "k" }, bundle });
      const { needs } = parts ? await presets.add({ name: "Mine", parts }) : (await presets.list()).builtIn.find(({ id }) => id === "computer")!;
      return needs.flatMap((need) => (need.kind === "download" ? [need] : []));
    };
    const hears = { kind: "download", model: "moonshine", bytes: BYTES_OF.moonshine, downloads: ["moonshine"] }, speaks = { kind: "download", model: "kokoro", bytes: BYTES_OF.kokoro, downloads: ["kokoro"] };
    const program = { kind: "download", model: "program", bytes: BYTES_OF.program, downloads: ["moonshine", "kokoro"] };
    expect(await downloads(voiceHereStandIn())).toEqual([hears, speaks, program]);

    const halfWay = voiceHereStandIn({ states: { moonshine: { phase: "unfinished", received: 21_000_000 }, kokoro: { phase: "downloading", received: 5_000_000 } }, programBytesLeft: 4_000_000 });
    expect(await downloads(halfWay)).toEqual([{ ...hears, bytes: hears.bytes - 21_000_000 }, { ...speaks, bytes: speaks.bytes - 5_000_000, isRunning: true }, { ...program, bytes: 4_000_000, isRunning: true }]);

    const READY = { phase: "ready" } as const;
    expect(await downloads(voiceHereStandIn({ states: { moonshine: READY, kokoro: { phase: "failed", received: 0, offline: true } }, programBytesLeft: 0 }))).toEqual([speaks]);
    expect(await downloads(voiceHereStandIn({ states: { moonshine: READY, kokoro: READY } }))).toEqual([]);
    expect(await downloads(voiceHereStandIn({ states: { moonshine: { phase: "downloading", received: 0 } } }), { ...MIX, speaks: { from: "local" } })).toEqual([speaks, { ...program, downloads: ["kokoro"] }]);

    const waitsForTheProgram = (phase: "unfinished" | "downloading") => voiceHereStandIn({ states: { moonshine: { phase, received: BYTES_OF.moonshine } } });
    expect(await downloads(waitsForTheProgram("unfinished"), { ...MIX, hears: { from: "local" } })).toEqual([{ ...program, downloads: ["moonshine"] }]);
    expect(await downloads(waitsForTheProgram("downloading"), { ...MIX, hears: { from: "local" } })).toEqual([{ ...program, downloads: ["moonshine"], isRunning: true }]);
  });

  it("asks, on the preset of this computer, for the first model of each list that runs here", async () => {
    const wants = async (bundle: VoiceHere) => (await presetsWith({ bundle }).list()).builtIn.find(({ id }) => id === "computer")!;
    expect(await wants(voiceHereStandIn(EVERY_MODEL))).toMatchObject({ models: { hears: "TinyASR", speaks: "Phonon" }, needs: [{ model: "tinyasr", downloads: ["tinyasr-vi"] }, { model: "phonon" }, { model: "program" }] });
    expect(await wants(voiceHereStandIn({ hears: ["tinyasr", "moonshine"] }))).toMatchObject({ models: { hears: "TinyASR", speaks: "Kokoro" } });
  });

  it("asks for the file of the language in use when TinyASR is picked, and for nothing once it is here", async () => {
    const parts: PresetParts = { ...MIX, hears: { from: "local", model: "tinyasr" } };
    const needsWith = async (bundle: VoiceHere) => (await presetsWith({ tts: { key: "k" }, bundle }).add({ name: "Mine", parts })).needs;
    expect(await needsWith(voiceHereStandIn({ ...EVERY_MODEL, programBytesLeft: 0 }))).toEqual([{ kind: "download", model: "tinyasr", bytes: BYTES_OF.tinyasr, downloads: ["tinyasr-vi"] }]);
    expect(await needsWith(voiceHereStandIn({ ...EVERY_MODEL, states: { tinyasr: { phase: "ready" } } }))).toEqual([]);
  });

  it("says a computer can't run the models, instead of offering a download, and offers none there", async () => {
    const presets = presetsWith({ bundle: voiceHereStandIn({ hears: [], speaks: [] }) });
    expect((await presets.list()).builtIn.find(({ id }) => id === "computer")!.needs).toEqual([{ kind: "cannot-run", model: "tinyasr" }, { kind: "cannot-run", model: "phonon" }]);
    const { hears, speaks } = await presets.parts();
    expect([...hears, ...speaks].filter(({ from }) => from === "local")).toEqual([]);
  });

  it("says a computer can't run a picked model that others can", async () => {
    const mine = await presetsWith({ groq: { key: "k" } }).add({ name: "Mine", parts: { ...MIX, speaks: { from: "local", model: "phonon" } } });
    expect(mine).toMatchObject({ models: { speaks: "Phonon" }, needs: [{ kind: "cannot-run", model: "phonon" }] });
  });
});

describe("the model that thinks", () => {
  const signedOut = engine("work", { "model-usual": "Usual" }, { snapshot: { state: "available", authenticated: false } });

  it("is the picked one, or the same model on another account of the same AI", async () => {
    const presets = presetsWith({ groq: { key: "k" }, tts: { key: "k" }, engines: [HOME_CLAUDE, signedOut] });
    expect(await presets.add({ name: "a", parts: thinkingWith({ instanceId: "claude", engine: "claudeAgent", model: "model-quick" }) })).toMatchObject({ models: { thinks: "Quick" }, needs: [] });
    expect(await presets.add({ name: "b", parts: thinkingWith({ instanceId: "work", engine: "claudeAgent", model: "model-usual" }) })).toMatchObject({ models: { thinks: "Usual" }, needs: [] });
    expect(await presets.add({ name: "c", parts: thinkingWith({ instanceId: "codex", engine: "codex", model: "model-usual" }) })).toMatchObject({ needs: [{ kind: "engine", why: "ai-not-ready" }] });
  });

  it("says why nothing thinks: no AI at all, the picked AI signed out, its model gone, or nothing picked", async () => {
    const codex = engine("codex", { "gpt-6-luna": "Luna" }, { driverKind: "codex" }), needs = async (engines: SelectableInstance[], parts: PresetParts) => (await presetsWith({ groq: { key: "k" }, tts: { key: "k" }, engines }).add({ name: "a", parts })).needs;
    const onWork = thinkingWith({ instanceId: "work", engine: "claudeAgent", model: "model-usual" });
    expect(await needs([signedOut], onWork)).toEqual([{ kind: "engine", why: "none-signed-in" }]);
    expect(await needs([signedOut, codex], onWork)).toEqual([{ kind: "engine", why: "ai-not-ready" }]);
    expect(await needs([HOME_CLAUDE], thinkingWith({ instanceId: "claude", engine: "claudeAgent", model: "gone" }))).toEqual([{ kind: "engine", why: "model-gone" }]);
    expect(await needs([signedOut, codex], MIX)).toEqual([{ kind: "engine", why: "nothing-picked" }]);
  });

  it("comes with the account that answers here, and the saved level, while the saved pick stays as it was", async () => {
    const presets = presetsWith({ engines: [HOME_CLAUDE, signedOut] }), pick = { instanceId: "other-computer", engine: "claudeAgent", model: "model-quick", effort: "high" } as const;
    expect(await presets.add({ name: "a", parts: thinkingWith(pick) })).toMatchObject({ parts: { thinks: { pick } }, thinksPickHere: { ...pick, instanceId: "claude" } });
    for (const parts of [MIX, thinkingWith({ ...pick, model: "gone" })]) expect(await presets.add({ name: "b", parts })).not.toHaveProperty("thinksPickHere");
  });

  it("is the quick one of the same AI without a pick, and the usual one where that AI has none it may use", async () => {
    const claude = engine("claude", { "claude-opus-5-6": "Opus", "claude-haiku-5-5": "Haiku" });
    const thinks = async (given: Parameters<typeof presetsWith>[0]) => (await presetsWith({ engines: [claude], ...given }).add({ name: "a", parts: MIX })).models.thinks;
    expect(await thinks({})).toBe("Haiku");
    expect(await thinks({ quickModelsUsable: false })).toBe("Opus");
    expect(await thinks({ refusedQuick: ["claude-haiku-5-5"] })).toBe("Opus");
    expect((await presetsWith().add({ name: "a", parts: MIX })).models).toEqual({ hears: "Whisper Large v3 Turbo", thinks: "Usual", speaks: "Eleven v4 Turbo" });
  });
});

describe("an AI whose program Tako can't keep to what a call allows", () => {
  const grok = engine("grok", { "grok-5": "Grok 5" }, { driverKind: "grokAgent" });
  const itsModel = thinkingWith({ instanceId: "grok", engine: "grokAgent", model: "grok-5" });

  it("is listed with the reason, beside the ones that can think on a call", async () => {
    expect((await presetsWith({ engines: [HOME_CLAUDE, grok] }).parts()).thinks).toEqual([{ instanceId: "claude", engine: "claudeAgent", usesFunctions: {} }, { instanceId: "grok", engine: "grokAgent", notOnCalls: "cannot-be-limited" }]);
  });

  it("can't be saved as what thinks, and never thinks for a preset that picks nothing", async () => {
    const presets = presetsWith({ engines: [grok, HOME_CLAUDE] });
    await expect(presets.add({ name: "a", parts: itsModel })).rejects.toMatchObject({ status: 400 });
    const { id, models } = await presets.add({ name: "a", parts: MIX });
    expect(models.thinks).toBe("Usual");
    await expect(presets.change(id, { parts: itsModel })).rejects.toMatchObject({ status: 400 });
  });

  it("leaves a preset saved with it in need of another AI, by its model's name, while its other parts can still change", async () => {
    const typed = thinkingWith({ instanceId: "oc", engine: "opencodeGo", model: "typed::openrouter/some-model" }), openCode = engine("oc", { "opencode/listed": "Listed" }, { driverKind: "opencodeGo" });
    const presets = presetsWith({ engines: [openCode, HOME_CLAUDE], groq: { key: "k" }, tts: { key: "k" }, voice: { presets: [{ id: "old", name: "Old", parts: typed }] } });
    const needsAnother = { models: { thinks: "openrouter/some-model" }, needs: [{ kind: "engine", why: "ai-not-ready" }] };
    expect((await presets.list()).own).toMatchObject([needsAnother]);
    expect(await presets.change("old", { parts: { hears: { from: "groq", model: "whisper-large-v3-turbo" } } })).toMatchObject(needsAnother);
  });
});

describe("trying the model that is to think on calls", () => {
  let home = "", isKeyRefused = false, isOffline = false, requests = 0;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), "tako-tries-")); isKeyRefused = isOffline = false; requests = 0; });
  afterEach(() => removeTempDir(home));
  const complete: NonNullable<ProviderInstance["adapter"]["chatCompletion"]> = async ({ model, messages }) => {
    requests += 1;
    if (isOffline) throw new TypeError("fetch failed");
    if (isKeyRefused) throw new Error("The key was refused.");
    return {
      text: "ok", reasoning: "", protocolReasoning: "", protocolReasoningDetails: [], usage: null, finishReason: null,
      toolCalls: model === "talks-only" || messages.at(-1)!.role === "tool" ? [] : [{ id: "1", type: "function", function: { name: "keep_quiet", arguments: "{}" } }],
    };
  };
  const keyed = (first: string, second: string, { version = "1.0" } = {}) => ({
    groq: { key: "k" }, tts: { key: "k" }, engines: [engine("keyed", { [first]: first, [second]: second }, { driverKind: "openai-compat", snapshot: { state: "available", authenticated: true, version } })],
    thinkers: createThinkers({ instance: () => ({ adapter: { chatCompletion: complete } }) as ProviderInstance, configs: () => ({ keyed: { driver: "openai-compat" } }), drivers: [], file: join(home, "call-models.json") }),
  });
  const started = (version?: string) => presetsWith(keyed("uses-them", "talks-only", { version }));
  const pick = (model: string) => thinkingWith({ instanceId: "keyed", engine: "openai-compat", model });
  const seen = async (presets: ReturnType<typeof presetsWith>) => (await presets.parts()).thinks[0]!.usesFunctions;

  it("refuses one that uses no functions with the reason as it is saved, and saves one that does", async () => {
    const presets = presetsWith(keyed("uses-them", "talks-only"));
    await expect(presets.add({ name: "a", parts: pick("talks-only") })).rejects.toMatchObject({ status: 409, message: expect.stringContaining("could not hand over work") });
    const { id, needs } = await presets.add({ name: "a", parts: pick("uses-them") });
    expect(needs).toEqual([]);
    await expect(presets.change(id, { parts: { thinks: (pick("talks-only") as Mix).thinks } })).rejects.toMatchObject({ status: 409 });
    expect((await presets.list()).own).toMatchObject([{ id, parts: pick("uses-them") }]);
    expect(await seen(presets)).toEqual({ "uses-them": true });
  });

  it("passes at once in every preset, also after a restart, once the model passed", async () => {
    await started().add({ name: "a", parts: pick("uses-them") });
    requests = 0;
    const restarted = started();
    expect(await seen(restarted)).toEqual({ "uses-them": true });
    const { id } = await restarted.add({ name: "a", parts: pick("uses-them") });
    await restarted.add({ name: "b", parts: pick("uses-them") });
    await restarted.use(id);
    expect(requests).toBe(0);
  });

  it("happens again when the AI's program has a new version", async () => {
    await started("1.0").add({ name: "a", parts: pick("uses-them") });
    const updated = started("1.1");
    expect(await seen(updated)).toEqual({});
    isKeyRefused = true;
    await expect(updated.add({ name: "a", parts: pick("uses-them") })).rejects.toMatchObject({ status: 409 });
  });

  it("happens again on the next pick after it failed, and can pass then", async () => {
    const presets = started();
    isKeyRefused = true;
    await expect(presets.add({ name: "a", parts: pick("uses-them") })).rejects.toMatchObject({ status: 409, message: "The key was refused." });
    isKeyRefused = false;
    expect((await presets.add({ name: "a", parts: pick("uses-them") })).needs).toEqual([]);
  });

  it("says in plain words that the AI could not be reached, and keeps the preset that calls use", async () => {
    const presets = presetsWith(keyed("uses-them", "talks-only")), { id } = await presets.add({ name: "a", parts: MIX });
    isOffline = true;
    await expect(presets.use(id)).rejects.toMatchObject({ status: 409, message: "Tako couldn't reach that AI just now. Try again." });
    expect((await presets.list()).inUse).not.toBe(id);
    isOffline = false;
    expect((await presets.use(id)).inUse).toBe(id);
  });

  it("refuses for calls a model nobody picked that uses no functions, and the preset says what is wrong while its other parts still change", async () => {
    const presets = presetsWith(keyed("talks-only", "uses-them")), { id } = await presets.add({ name: "a", parts: MIX });
    await expect(presets.use(id)).rejects.toMatchObject({ status: 409 });
    const unusable = { needs: [{ kind: "engine", why: "no-functions" }] };
    expect((await presets.list()).own).toMatchObject([unusable]);
    expect(await presets.change(id, { parts: { hears: { from: "groq", model: "whisper-large-v3-turbo" } } })).toMatchObject(unusable);
    await presets.change(id, { parts: { thinks: (pick("uses-them") as Mix).thinks } });
    expect((await presets.use(id)).inUse).toBe(id);
  });
});

describe("what the page is told thinks when nothing is picked", () => {
  const claude = engine("work", { "claude-opus-5-6": "Opus", "claude-haiku-5-5": "Haiku" });
  const DEEPGRAM: PresetParts = { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } };

  it("is the account, the kind of AI and the model, on built-in and own presets", async () => {
    const presets = presetsWith({ engines: [claude] }), unpicked = { instanceId: "work", engine: "claudeAgent", model: "claude-haiku-5-5" };
    expect((await presets.add({ name: "a", parts: MIX })).thinksUnpicked).toEqual(unpicked);
    expect((await presets.list()).builtIn.find(({ id }) => id === "computer")!.thinksUnpicked).toEqual(unpicked);
  });

  it("is left out with a pick, in a service's own call, and without any AI", async () => {
    const presets = presetsWith({ engines: [claude] });
    for (const parts of [thinkingWith({ instanceId: "work", engine: "claudeAgent", model: "claude-opus-5-6" }), DEEPGRAM, { live: "gemini" } as const]) expect(await presets.add({ name: "a", parts })).not.toHaveProperty("thinksUnpicked");
    expect(await presetsWith({ engines: [] }).add({ name: "a", parts: MIX })).not.toHaveProperty("thinksUnpicked");
  });
});

describe("whether a service's own models can think in a preset", () => {
  const on = (service: "elevenlabs" | "deepgram", hears?: string, speaks?: string): PresetParts => ({ hears: { from: service, ...(hears ? { model: hears } : {}) }, thinks: { by: "tako" }, speaks: { from: service, ...(speaks ? { model: speaks } : {}) } });

  it.each([
    [on("elevenlabs"), "elevenlabs"], [on("elevenlabs", "scribe_v3_live", "eleven_v3_conversational"), "elevenlabs"], [on("deepgram"), "deepgram"],
    [on("elevenlabs", "scribe_v2_realtime"), undefined], [on("elevenlabs", undefined, "eleven_v4"), undefined], [on("deepgram", "nova-3-medical"), undefined], [MIX, undefined], [{ live: "gemini" } as const, undefined],
  ])("is said as a save takes them: %j", async (parts, service) => {
    const presets = presetsWith(), saved = await presets.add({ name: "a", parts });
    expect(saved.thinksFrom).toBe(service);
    if ("live" in parts) return;
    for (const one of ["elevenlabs", "deepgram"] as const) {
      const taken = await presets.change(saved.id, { parts: { ...parts, thinks: { by: "service", service: one } } }).then(() => true, () => false);
      expect(taken).toBe(one === service);
    }
  });

  it.each(["elevenlabs", "deepgram"] as const)("names the models that keep %s thinking, and every other offered one switches", async (service) => {
    const presets = presetsWith(), parts: PresetParts = { ...on(service), thinks: { by: "service", service } };
    const { thinksStaysWith } = await presets.add({ name: "a", parts }), offers = await presets.parts();
    for (const part of ["hears", "speaks"] as const) for (const { id: model } of offers[part].find(({ from }) => from === service)!.models) {
      const { id } = await presets.add({ name: "b", parts });
      expect((await presets.change(id, { parts: { [part]: { from: service, model } } })).thinksWas === undefined, `${part} ${model}`).toBe(thinksStaysWith![part].includes(model));
    }
    expect(await presets.add({ name: "c", parts: MIX })).not.toHaveProperty("thinksStaysWith");
  });
});

describe("the parts to choose from", () => {
  it("say which service has a key, and which list is read only when it is opened", async () => {
    const { hears, speaks } = await presetsWith({ tts: { deepgramKey: "k" } }).parts();
    expect(hears.find(({ from }) => from === "deepgram")).toEqual({ from: "deepgram", hasKey: true, rest: "ask", recommended: { id: "nova-3", name: "Nova-3" }, models: [{ id: "nova-3", name: "Nova-3" }] });
    expect(hears.find(({ from }) => from === "elevenlabs")).toMatchObject({ hasKey: false, rest: "listed", models: [{ id: "scribe_v2_realtime" }, { id: "scribe_v3_live" }] });
    expect(speaks.find(({ from }) => from === "elevenlabs")).toMatchObject({ rest: "listed", models: [{ id: "eleven_v4_turbo" }, { id: "eleven_v4" }, { id: "eleven_v3_conversational" }, { id: "eleven_flash_v2_5" }] });
    expect(speaks.find(({ from }) => from === "deepgram")).toMatchObject({ hasKey: true, rest: "listed", models: [{ id: "flux", name: "Flux" }] });
    expect(speaks.find(({ from }) => from === "openai")).toMatchObject({ hasKey: false, rest: "listed", models: [{ id: "gpt-realtime-2.1-mini" }, { id: "gpt-realtime-2.1" }] });
  });

  it("let Deepgram hold the call itself with the voice model that is offered for it", async () => {
    const presets = presetsWith({ tts: { deepgramKey: "k" } }), { speaks } = await presets.parts();
    const { id: model } = speaks.find(({ from }) => from === "deepgram")!.recommended;
    const saved = await presets.add({ name: "a", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram", model } } });
    expect(saved).toMatchObject({ runs: "on-the-service", models: { speaks: "Flux" } });
    expect((await presets.use(saved.id)).inUse).toBe(saved.id);
  });

  it("can all be saved as they are offered, also a model with spaces from the person's own server", async () => {
    const presets = presetsWith({ voice: { ownServerUrl: "http://127.0.0.1:1", ownServerModel: "My Whisper" } });
    const { hears, speaks } = await presets.parts();
    expect(hears.find(({ from }) => from === "own-server")!.recommended.id).toBe("My Whisper");
    for (const { from, models } of hears) for (const { id } of models) expect((await presets.add({ name: "a", parts: { ...MIX, hears: { from, model: id } } })).parts).toMatchObject({ hears: { from, model: id } });
    for (const { from, models } of speaks) for (const { id } of models) expect((await presets.add({ name: "a", parts: { ...MIX, speaks: { from, model: id } } })).parts).toMatchObject({ speaks: { from, model: id } });
  });

  it("offers each model on this computer in the state that model is in, the first one recommended", async () => {
    const { hears, speaks } = await presetsWith({ bundle: voiceHereStandIn({ ...EVERY_MODEL, states: { tinyasr: { phase: "failed", received: 9, offline: true }, kokoro: { phase: "downloading", received: 4 } } }) }).parts();
    const [hearing, speaking] = [hears, speaks].map((offers) => offers.find(({ from }) => from === "local")!);
    expect(hearing).toMatchObject({ recommended: { id: "tinyasr" }, models: [{ id: "tinyasr", onComputer: { downloadedAs: "tinyasr-vi", bytes: BYTES_OF.tinyasr, state: { phase: "failed", received: 9, offline: true } } }, { id: "moonshine" }] });
    expect(speaking).toMatchObject({ recommended: { id: "phonon" }, models: [{ id: "phonon" }, { id: "kokoro", onComputer: { state: { phase: "downloading", received: 4 } } }] });
  });
});

describe("changing one part", () => {
  const ELEVENLABS: PresetParts = { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } };
  const keys = { groq: { key: "k" }, tts: { key: "k", deepgramKey: "k" } };

  it("leaves the others alone, also when two changes come at once", async () => {
    const presets = presetsWith(keys), { id } = await presets.add({ name: "Mine", parts: MIX });
    await Promise.all([presets.change(id, { parts: { hears: { from: "deepgram" } } }), presets.change(id, { parts: { speaks: { from: "openai" } } })]);
    expect((await presets.list()).own).toMatchObject([{ parts: { hears: { from: "deepgram" }, thinks: { by: "tako" }, speaks: { from: "openai" } } }]);
  });

  it.each([
    ["Hears leaves the service", { hears: { from: "deepgram" } }], ["Speaks leaves the service", { speaks: { from: "openai" } }],
    ["Hears takes a model the service's own call does not use", { hears: { from: "elevenlabs", model: "scribe_v2_realtime" } }],
    ["the whole is sent with the service's model still in it", { ...ELEVENLABS, speaks: { from: "deepgram" } }],
  ] as const)("goes over to Tako's own thinking when %s, and says what thought before", async (_what, parts) => {
    const presets = presetsWith(keys), { id } = await presets.add({ name: "Mine", parts: ELEVENLABS });
    const changed = await presets.change(id, { parts });
    expect(changed).toMatchObject({ parts: { ...ELEVENLABS, ...parts, thinks: { by: "tako" } }, runs: "in-tako", models: { thinks: "Usual" }, thinksUnpicked: { model: "model-usual" }, thinksWas: { service: "elevenlabs", name: "GLM 5.2" } });
    expect((await presets.change(id, { parts: { speaks: { from: "openai" } } }))).not.toHaveProperty("thinksWas");
  });

  it("keeps the service's own thinking while its call can still run", async () => {
    const presets = presetsWith(keys), { id } = await presets.add({ name: "Mine", parts: ELEVENLABS });
    const changed = await presets.change(id, { parts: { speaks: { from: "elevenlabs", model: "eleven_v3_conversational" } } });
    expect(changed).toMatchObject({ parts: { thinks: { by: "service", service: "elevenlabs" } }, runs: "on-the-service" });
    expect(changed).not.toHaveProperty("thinksWas");
  });

  it("refuses a service's own thinking where that service does not hold the call, and one part of a live voice", async () => {
    const presets = presetsWith(keys), { id } = await presets.add({ name: "Mine", parts: MIX }), { id: live } = await presets.add({ name: "Live", parts: { live: "gemini" } });
    await expect(presets.change(id, { parts: { thinks: { by: "service", service: "elevenlabs" } } })).rejects.toMatchObject({ status: 400 });
    await expect(presets.change(live, { parts: { speaks: { from: "openai" } } })).rejects.toMatchObject({ status: 400 });
    expect((await presets.change(live, { parts: MIX })).parts).toEqual(MIX);
  });
});

describe("the voices a bot can pick for calls", () => {
  const NONE = { kind: "stops", stops: [1] }, range = (min: number, max: number) => ({ kind: "range", min, max, step: 0.05 });
  const inUse = async (preset: PresetParts | string, keys: Partial<AppConfig> = {}) => {
    const presets = presetsWith(keys);
    await presets.use(typeof preset === "string" ? preset : (await presets.add({ name: "Mine", parts: preset })).id);
    return presets.voicesInUse();
  };

  it.each([
    [{ from: "elevenlabs" }, "elevenlabs", NONE],
    [{ from: "elevenlabs", model: "eleven_flash_v2_5" }, "elevenlabs", range(0.7, 1.2)],
    [{ from: "openai" }, "openai-speaking", range(0.5, 1.5)],
    [{ from: "gemini" }, "gemini", { kind: "words" }],
    [{ from: "xai" }, "xai", range(0.7, 1.5), "eve"],
    [{ from: "deepgram" }, "deepgram", range(0.5, 1.5)],
  ] as const)("come from what speaks, with the speeds its model takes: %o", async (speaks, list, speeds, usual: string | null = null) => {
    expect(await inUse({ ...MIX, speaks })).toEqual({ list, speeds, usual, voices: [], trouble: "key" });
  });

  it("are OpenAI's longer list in its own calls and its shorter one for a preset's words", async () => {
    const keys = { openai: { key: "k" } }, live = (await inUse("openai", keys))!, speaking = (await inUse({ ...MIX, speaks: { from: "openai" } }, keys))!;
    expect([live.list, live.voices.length, speaking.list, speaking.voices.length]).toEqual(["openai", expect.any(Number), "openai-speaking", 10]);
    expect(live.voices.length).toBeGreaterThan(speaking.voices.length);
  });

  it("are none while no preset is in use, and while the page itself speaks", async () => {
    expect(await presetsWith().voicesInUse()).toBeNull();
    expect(await inUse("computer")).toBeNull();
  });
});

describe("a person's own ElevenLabs agent", () => {
  const withOwnAgent = () => presetsWith({ tts: { key: "k" }, voice: { elevenLabsUses: "own", elevenLabsOwn: { agentId: "a1", name: "Reception", setsSpeed: false } } });
  const elevenLabs = (voice?: string): PresetParts => ({ hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs", ...(voice ? { model: voice } : {}) } });

  it("is named as what decides the models, and a preset that picks one is refused for calls", async () => {
    const presets = withOwnAgent();
    expect((await presets.list()).builtIn.find(({ id }) => id === "elevenlabs")).toMatchObject({ models: {}, setInAgent: { id: "a1", name: "Reception" }, needs: [] });
    const { id } = await presets.add({ name: "Other voice", parts: elevenLabs("eleven_v3_conversational") });
    await expect(presets.use(id)).rejects.toMatchObject({ status: 409 });
    const plain = await presets.add({ name: "Plain", parts: elevenLabs() });
    expect((await presets.use(plain.id)).inUse).toBe(plain.id);
    expect((await presets.use("elevenlabs")).inUse).toBe("elevenlabs");
  });
});

describe("removing the voice on this computer", () => {
  const after = (voice: AppConfig["voice"]) => {
    const config: AppConfig = { tts: { deepgramKey: "k" }, voice };
    const left = Object.entries({ ...voice, ...withoutLocalVoice(config) }).filter(([, value]) => value !== null);
    return callServiceOf({ ...config, voice: Object.fromEntries(left) }, ["deepgram", "gemini"]);
  };

  it("moves calls that used it to a service with a key, and leaves any other choice", () => {
    expect(after(choosing("local"))).toBe("deepgram");
    expect(after({ callService: "local" })).toBe("deepgram");
    expect(after(choosing("gemini"))).toBe("gemini");
    expect(after({ callService: "local", callPreset: "" })).toBeNull();
  });
});
