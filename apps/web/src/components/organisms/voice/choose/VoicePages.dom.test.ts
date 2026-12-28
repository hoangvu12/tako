// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { ElevenLabsAgentState, ModelUse, VoiceModel, VoiceModels, VoiceServiceId, VoiceServiceStatus, VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import { SPEEDS_TAKEN } from "../../../../../../../packages/shared/voice-speeds";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { openVoiceService } from "@/lib/open-settings";
import { registerPhoneVoice } from "@/lib/voice-input/device";
import { setVoicePrefs, voicePrefs } from "@/lib/voice-input/prefs";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore } from "@/state/store";
import { SubPageContext } from "@/components/molecules/sub-page";
import { VoiceHome, voiceSubPage } from "./VoicePages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

type Acts = VoiceServiceStatus["acts"];
const EVERYWHERE: Acts = { pause: true, wordsInCalls: true, wordsInDictation: true };
const STANDARD = { group: "Standard", usdPerMinute: 0.075 };
const ADVANCED = { group: "Advanced", usdPerMinute: 0.163 };
const HAIKU: VoiceModel = { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", price: STANDARD };
const DEEPGRAM_ANSWERING: VoiceModel[] = [
  HAIKU, { id: "gpt-5.5", name: "GPT-5.5", price: ADVANCED }, { id: "gpt-6-luna", name: "GPT-6 Luna", price: STANDARD }, { id: "gpt-9-new", name: "GPT-9 New" },
];
const NOVA: VoiceModel[] = [{ id: "nova-3", name: "Nova-3" }, { id: "nova-2", name: "Nova 2" }];

interface Home {
  voice: VoiceSettings;
  services: VoiceServiceStatus[];
  offered: Partial<Record<`${VoiceServiceId}/${ModelUse}`, VoiceModel[]>>;
  unreadable: Set<string>;
  knownGone: Set<string>;
  listWaitsFor?: Promise<void>;
  agent: ElevenLabsAgentState;
  presets: VoicePresets;
  saved: unknown[];
}

let home: Home;
let root: Root;
let tellThePage: (config: ConfigStatus) => void;
let notAnswering: string | null;

const service = (id: VoiceServiceStatus["id"], calls: boolean, dictation: boolean, models: ModelUse[], acts: Acts = EVERYWHERE): VoiceServiceStatus =>
  ({ id, calls, dictation, configured: true, last4: "9f2c", models, acts });

const live = (id: "gemini" | "xai" | "openai", keyed: boolean): WirePreset =>
  ({ id, parts: { live: id }, runs: "on-the-service", models: { live: `${id} live` }, needs: keyed ? [] : [{ kind: "key", service: id }] });
const ELEVENLABS: WirePreset = {
  id: "elevenlabs", parts: { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } },
  runs: "on-the-service", models: { hears: "Scribe v2 Realtime", thinks: "GLM 5.2", speaks: "Eleven v4 Turbo" }, thinksFrom: "elevenlabs", needs: [],
};
const DEEPGRAM: WirePreset = {
  id: "deepgram", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } },
  runs: "on-the-service", models: { hears: "Nova-3", thinks: "Claude Haiku 5.5", speaks: "Aura-2" }, thinksFrom: "deepgram", needs: [{ kind: "key", service: "deepgram" }],
};
const COMPUTER: WirePreset = {
  id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
  runs: "in-tako", models: { hears: "Parakeet", speaks: "Kokoro" }, needs: [{ kind: "download", model: "parakeet", bytes: 120_000_000, downloads: ["parakeet"] }, { kind: "download", model: "kokoro", bytes: 65_000_000, downloads: ["kokoro"] }],
};
const mix = (id: string, name: string): WirePreset => ({
  id, name, parts: { hears: { from: "groq" }, thinks: { by: "tako", pick: { instanceId: "one", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: "elevenlabs" } },
  runs: "in-tako", models: { hears: "Whisper Large v3", thinks: "Claude Haiku 5.5", speaks: "Eleven v4 Turbo" }, needs: [],
});

function freshHome(): Home {
  return {
    voice: { callService: "deepgram", speaks: { list: "deepgram", speeds: SPEEDS_TAKEN.deepgramEnglish, hasKey: true }, dictationHears: null, dictationThrough: "deepgram", language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null },
    services: [
      service("deepgram", true, true, ["answering", "hearing"]),
      service("gemini", true, false, ["answering"]),
      service("elevenlabs", true, true, ["answering", "voice", "hearing"]),
      service("openai", true, true, ["answering", "hearing"], { pause: true, wordsInCalls: false, wordsInDictation: true }),
      service("xai", true, false, ["answering"], { pause: false, wordsInCalls: true, wordsInDictation: false }),
    ],
    offered: {
      "deepgram/answering": DEEPGRAM_ANSWERING, "deepgram/hearing": NOVA,
      "gemini/answering": [{ id: "gemini-live-1", name: "Gemini Live 1" }, { id: "gemini-4-live", name: "Gemini 4 Live" }],
      "elevenlabs/answering": [{ id: "glm-52", name: "GLM 5.2" }], "elevenlabs/voice": [{ id: "eleven_v4_turbo", name: "Eleven v4 Turbo" }],
      "elevenlabs/hearing": [{ id: "scribe_v2_realtime", name: "Scribe v2 Realtime" }],
    },
    unreadable: new Set(),
    knownGone: new Set(),
    agent: { agent: { whose: "tako", id: "tako-agent", name: "Tako" }, check: { ok: true }, takoAgent: true },
    presets: { inUse: null, dictation: { offers: [], now: null }, builtIn: [live("gemini", false), live("xai", false), live("openai", true), ELEVENLABS, DEEPGRAM, COMPUTER], own: [] },
    saved: [],
  };
}

function modelsAnswer(id: VoiceServiceId, use: ModelUse): VoiceModels {
  if (id === "elevenlabs" && use !== "hearing" && home.agent.agent?.whose === "own") return { setInAgent: { id: home.agent.agent.id, name: home.agent.agent.name } };
  const offered = home.offered[`${id}/${use}`]!, recommended = offered[0]!, picked = use === "hearing" ? null : home.voice.models[id]?.[use] ?? null;
  if (home.unreadable.has(`${id}/${use}`)) {
    if (picked && home.knownGone.has(picked)) return { models: [recommended], recommended: recommended.id, picked, inUse: recommended.id, dropped: true, trouble: "network" };
    return { models: [recommended, ...(picked ? [{ id: picked, name: picked }] : [])], recommended: recommended.id, picked, inUse: picked ?? recommended.id, trouble: "network" };
  }
  const dropped = picked !== null && !offered.some((model) => model.id === picked);
  return { models: offered, recommended: recommended.id, picked, inUse: dropped || !picked ? recommended.id : picked, ...(dropped ? { dropped } : {}) };
}

function saveSettings(patch: Partial<VoiceSettings> & { models?: Record<string, Record<string, string | null>> }): void {
  home.saved.push(patch);
  const { models, ...rest } = patch;
  const picks: Record<string, Record<string, string>> = structuredClone(home.voice.models);
  for (const [id, uses] of Object.entries(models ?? {})) {
    for (const [use, model] of Object.entries(uses)) {
      picks[id] = { ...picks[id] };
      if (model) picks[id]![use] = model; else delete picks[id]![use];
    }
  }
  home.voice = { ...home.voice, ...rest, models: picks };
}

function answer(path: string, init?: RequestInit): Response | Promise<Response> {
  const method = init?.method ?? "GET";
  if (path === notAnswering) return Response.json({ error: "The server is busy." }, { status: 500 });
  const models = /^\/api\/voice\/services\/([\w-]+)\/models\/(\w+)$/.exec(path);
  if (models) return (home.listWaitsFor ?? Promise.resolve()).then(() => Response.json(modelsAnswer(models[1] as VoiceServiceId, models[2] as ModelUse)));
  if (path === "/api/voice/presets") return Response.json(home.presets);
  if (path === "/api/voice/parts") return Response.json({ thinks: [], hears: [], speaks: [] });
  if (path === "/api/voice/services") return Response.json({ services: home.services });
  if (path === "/api/voice/settings" && method === "PATCH") {
    saveSettings(JSON.parse(String(init!.body)));
    return Response.json({ voice: home.voice });
  }
  if (path === "/api/voice/local") return Response.json({ available: false, size: 0, model: { phase: "missing" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", models: [], program: { bytes: 0 } });
  if (path === "/api/voice/elevenlabs/agent") return Response.json(home.agent);
  if (path === "/api/voice/elevenlabs/agents") return Response.json({ agents: [{ id: "front-desk", name: "Front desk" }] });
  if (path === "/api/config") return Response.json({ voice: home.voice });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 6; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Shown({ first }: { first: string | undefined }) {
  const { state, dispatch } = useStore();
  const [at, open] = useState(first);
  useEffect(() => {
    tellThePage = (config) => { dispatch({ type: "configStatus", config }); publishLiveFrame({ kind: "config", ...config }); };
    tellThePage({ voice: home.voice } as ConfigStatus);
  }, [dispatch]);
  if (!state.config) return null;
  return createElement(SubPageContext.Provider, { value: { at, open, back: () => {} } }, at ? voiceSubPage(at) : createElement(VoiceHome, null, null));
}

async function show(page: "home" | VoiceServiceId | "groq"): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Shown, { first: page === "home" ? undefined : `voice-service:${page}` }))));
  await settle();
}

const askedAfterTheEvent = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });

async function savedElsewhere(change: Partial<VoiceSettings>, presets: Partial<VoicePresets> = {}): Promise<void> {
  home.voice = { ...home.voice, ...change };
  home.presets = { ...home.presets, ...presets };
  await act(async () => tellThePage({ voice: home.voice } as ConfigStatus));
  await askedAfterTheEvent();
  await settle();
}

const select = (name: string) => document.querySelector<HTMLButtonElement>(`[data-settings-select="${name}"]`)!;
const rowOf = (name: string) => select(name).closest("[data-setting-row]")!;
const rowTitled = (title: string) => [...document.querySelectorAll("[data-setting-row]")].find((row) => row.querySelector("[data-row-title]")?.textContent === title)!;
const thinksWith = () => rowTitled("Thinks").querySelector<HTMLButtonElement>("button[aria-haspopup]")!;
async function pickToThink(model: string): Promise<void> {
  await press(thinksWith());
  await press(document.querySelector(`[data-thinks-own-model="${model}"]`)!);
}
const says = (row: Element) => row.querySelector("[data-row-hint]")?.textContent ?? "";
const openList = (name: string) => document.getElementById(select(name).getAttribute("aria-controls")!)!;
const liveRows = () => select("voice-model-answering").closest("[data-voice-live-rows]")!;
const saysOfThinking = (rows: Element) => says(rows.querySelector('[data-voice-part="thinks"]')!);
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };

async function listOf(name: string): Promise<{ headings: string[]; options: HTMLElement[] }> {
  await press(select(name));
  return {
    headings: [...openList(name).querySelectorAll("[data-select-heading]")].map((heading) => [...heading.children].map((part) => part.textContent).join(" | ")),
    options: [...openList(name).querySelectorAll<HTMLElement>('[role="option"]')],
  };
}

async function choose(name: string, label: string): Promise<void> {
  const { options } = await listOf(name);
  await press(options.find((option) => option.textContent!.startsWith(label))!);
}

async function type(input: HTMLInputElement, text: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  home = freshHome();
  notAnswering = null;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("a service's model rows", () => {
  it("save the service's own model a person picks to think with, and go back to the recommended one", async () => {
    await show("deepgram");
    expect(thinksWith().textContent).toBe("Claude Haiku 5.5");
    await pickToThink("gpt-6-luna");
    expect(home.saved).toEqual([{ models: { deepgram: { answering: "gpt-6-luna" } } }]);
    await pickToThink("claude-haiku-5-5");
    expect(home.saved.at(-1)).toEqual({ models: { deepgram: { answering: null } } });
  });

  it("keep the saved model and offer the recommended one when the list can't be read, and read it again on Try again", async () => {
    home.voice.models = { gemini: { answering: "gemini-4-live" } };
    home.unreadable.add("gemini/answering");
    await show("gemini");
    const row = liveRows;
    expect([...row().querySelectorAll("[data-row-title]")].map((title) => title.textContent)).toEqual(["Hears", "Thinks", "Speaks"]);
    expect(saysOfThinking(row())).toBe("Couldn't load the model list. Calls keep this model.");
    expect(select("voice-model-answering").textContent).toBe("gemini-4-live");
    const { options } = await listOf("voice-model-answering");
    expect(options.map((option) => option.textContent)).toEqual(["Gemini Live 1Recommended", "gemini-4-live"]);
    await press(select("voice-model-answering"));
    home.unreadable.clear();
    await press([...row().querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    expect(saysOfThinking(row())).toBe("Answers on the call and hands work to your bot.");
    expect(select("voice-model-answering").textContent).toBe("Gemini 4 Live");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).not.toContain("Try again");
  });

  it("say that the saved model is no longer offered, not that the list can't be read, when both are so", async () => {
    home.voice.models = { gemini: { answering: "gemini-3.8-live" } };
    home.unreadable.add("gemini/answering");
    home.knownGone.add("gemini-3.8-live");
    await show("gemini");
    const row = liveRows;
    expect(saysOfThinking(row())).toBe("gemini-3.8-live is no longer offered. Calls use the recommended model.");
    expect(select("voice-model-answering").textContent).toBe("Gemini Live 1");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).toContain("Try again");
  });

  it("show the list that Try again read, also when the person picked from the short list before it arrived", async () => {
    home.voice.models = { gemini: { answering: "gemini-4-live" } };
    home.unreadable.add("gemini/answering");
    await show("gemini");
    const row = liveRows;
    home.unreadable.clear();
    let arrive!: () => void;
    home.listWaitsFor = new Promise<void>((resolve) => { arrive = resolve; });
    await press([...row().querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    await choose("voice-model-answering", "Gemini Live 1");
    expect(home.voice.models).toEqual({ gemini: {} });
    arrive();
    await settle();
    expect(saysOfThinking(row())).toBe("Answers on the call and hands work to your bot.");
    expect(select("voice-model-answering").textContent).toBe("Gemini Live 1");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).not.toContain("Try again");
  });

  it("offer no picker for the two call models of a person's own ElevenLabs agent, and say where they are set", async () => {
    home.agent = { agent: { whose: "own", id: "front-desk", name: "Front desk" }, check: { ok: true }, takoAgent: false };
    home.voice.callService = "elevenlabs";
    home.presets = { ...home.presets, builtIn: home.presets.builtIn.map((one) => (one.id === "elevenlabs" ? { ...one, models: {}, setInAgent: { whose: "own", id: "front-desk", name: "Front desk" } } : one)) };
    await show("elevenlabs");
    expect(select("voice-model-answering")).toBeNull();
    expect(select("voice-model-voice")).toBeNull();
    expect(rowTitled("Thinks").textContent).toContain("Set in “Front desk”");
    expect(rowTitled("Speaks").textContent).toContain("Set in “Front desk”");
    const calls = document.querySelector('[data-settings-block="voice-use-calls"]')!;
    expect(calls.querySelector("[data-settings-footnote]")!.textContent).toBe("“Front desk” is your own agent, so these two are changed at ElevenLabs.Open ElevenLabs");
  });

  it("follow an ElevenLabs agent picked on another computer", async () => {
    home.voice = { ...home.voice, callService: "elevenlabs", elevenLabsAgent: "tako-agent" };
    await show("elevenlabs");
    expect(thinksWith().textContent).toBe("GLM 5.2");
    home.agent = { agent: { whose: "own", id: "front-desk", name: "Front desk" }, check: { ok: true }, takoAgent: false };
    await savedElsewhere({ elevenLabsAgent: "front-desk" }, { builtIn: home.presets.builtIn.map((one) => (one.id === "elevenlabs" ? { ...one, models: {}, setInAgent: { whose: "own", id: "front-desk", name: "Front desk" } } : one)) });
    expect(document.querySelector('[data-settings-block="voice-use-calls"]')!.textContent).toContain("“Front desk” is your own agent");
    expect(rowTitled("Thinks").textContent).toContain("Set in “Front desk”");
  });

  it("offer both call models with the agent Tako made", async () => {
    await show("elevenlabs");
    expect([thinksWith().textContent, document.querySelector('[data-voice-part-list="speaks"]')?.textContent]).toEqual(["GLM 5.2", "Eleven v4 Turbo"]);
    expect(document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')!.textContent).toBe("Tako saves what thinks and what speaks in its agent “Tako” in your ElevenLabs account.");
  });
});

const presetRow = (id: string) => document.querySelector<HTMLElement>(`[data-voice-preset="${id}"]`)!;
const presetsShown = () => [...document.querySelectorAll("[data-voice-preset]")].map((row) => row.querySelector("[data-row-title]")!.textContent);
const noneInUse = () => document.querySelector("[data-voice-none-in-use]")?.textContent ?? null;
const inUseOnThePage = () => [...document.querySelectorAll("[data-voice-preset]")].filter((row) => row.textContent!.includes("In use")).map((row) => row.getAttribute("data-voice-preset"));

describe("the list of presets", () => {
  it("lists the live voices, then the services, then the computer with its download size, and marks none before one is chosen", async () => {
    await show("home");
    expect(presetsShown()).toEqual(["Gemini LiveLive voice", "Grok LiveLive voice", "OpenAI LiveLive voice", "ElevenLabs", "Deepgram", "On this computer"]);
    expect(says(presetRow("gemini"))).toBe("Hears, thinks and speaks as one model");
    expect(says(presetRow("elevenlabs"))).toBe("Scribe v2 Realtime hears, GLM 5.2 thinks, Eleven v4 Turbo speaks");
    expect(says(presetRow("computer"))).toBe("Parakeet hears, your Tako model thinks, Kokoro speaks");
    expect(presetRow("computer").textContent).toContain("185 MB");
    expect(inUseOnThePage()).toEqual([]);
    expect(noneInUse()).toBe("No preset is in use, so calls can't start.");
  });

  it("offers no way into the voice on this computer, and no size, on a computer that cannot run it", async () => {
    home.presets = { ...home.presets, builtIn: home.presets.builtIn.map((preset) => (preset.id === "computer" ? { ...COMPUTER, needs: [{ kind: "cannot-run", model: "parakeet" }, { kind: "cannot-run", model: "kokoro" }] } : preset)) };
    await show("home");
    expect(presetRow("computer").textContent).toBe("On this computerNot available for this kind of computer");
    await press(presetRow("computer"));
    expect(presetsShown()).toHaveLength(6);
  });

  it("says which services have their key", async () => {
    await show("home");
    const keyed = [...document.querySelectorAll("[data-voice-preset]")].filter((row) => row.textContent!.includes("Key added")).map((row) => row.getAttribute("data-voice-preset"));
    expect(keyed).toEqual(["openai", "elevenlabs"]);
  });

  it("opens a service's page from its row with the keyboard", async () => {
    await show("home");
    const row = presetRow("deepgram");
    row.focus();
    expect(document.activeElement).toBe(row);
    await press(row);
    expect(document.querySelector("[data-voice-page]")!.getAttribute("data-voice-page")).toBe("deepgram");
  });

  it("opens the voice on this computer from its row", async () => {
    await show("home");
    await press(presetRow("computer"));
    expect(document.querySelector("[data-voice-page]")!.getAttribute("data-voice-page")).toBe("local");
  });

  it("opens a person's own preset from its row with the keyboard", async () => {
    home.presets = { ...home.presets, own: [mix("mix-1", "Daily calls")] };
    await show("home");
    const row = presetRow("mix-1");
    row.focus();
    expect(document.activeElement).toBe(row);
    await press(row);
    expect(presetsShown()).toEqual([]);
  });

  it("marks the one preset in use, a person's own included", async () => {
    home.presets = { ...home.presets, inUse: "mix-1", own: [mix("mix-1", "Daily calls"), mix("mix-2", "Accurate hearing")] };
    await show("home");
    expect(presetsShown().slice(-2)).toEqual(["Daily calls", "Accurate hearing"]);
    expect(says(presetRow("mix-1"))).toBe("Whisper Large v3 hears, Claude Haiku 5.5 thinks, Eleven v4 Turbo speaks");
    expect(inUseOnThePage()).toEqual(["mix-1"]);
    expect(noneInUse()).toBeNull();
  });

  it("shows a preset saved elsewhere, and the one chosen elsewhere", async () => {
    await show("home");
    expect(presetsShown()).toHaveLength(6);
    await savedElsewhere({ callService: null }, { own: [mix("mix-9", "Evening calls")] });
    expect(presetsShown().at(-1)).toBe("Evening calls");
    await savedElsewhere({ callService: "elevenlabs" }, { inUse: "elevenlabs" });
    expect(inUseOnThePage()).toEqual(["elevenlabs"]);
    await savedElsewhere({ callService: null }, { inUse: null });
    expect(inUseOnThePage()).toEqual([]);
    expect(noneInUse()).toBe("No preset is in use, so calls can't start.");
  });

  it("shows a preset added, renamed or deleted elsewhere at once, with no voice setting changed", async () => {
    await show("home");
    await savedElsewhere({}, { own: [mix("mix-3", "Morning calls")] });
    expect(presetsShown().at(-1)).toBe("Morning calls");
    await savedElsewhere({}, { own: [mix("mix-3", "Early calls")] });
    expect(presetsShown().at(-1)).toBe("Early calls");
    await savedElsewhere({}, { own: [] });
    expect(presetsShown()).toHaveLength(6);
  });

  it("warns on the row of the preset in use when its ElevenLabs agent is gone, with the sentence its own page shows", async () => {
    home.voice.callService = "elevenlabs";
    home.agent = { agent: { whose: "own", id: "front-desk", name: "Front desk" }, check: { ok: false, reason: "gone" }, takoAgent: false };
    home.presets = { ...home.presets, inUse: "elevenlabs", builtIn: home.presets.builtIn.map((one) => (one.id === "elevenlabs" ? { ...one, needs: [{ kind: "agent" }] } : one)) };
    await show("home");
    expect(presetRow("elevenlabs").querySelector('[role="alert"]')!.textContent).toBe("The agent “Front desk” is no longer in your ElevenLabs account.");
    expect(document.querySelectorAll('[data-voice-preset] [role="alert"]')).toHaveLength(1);
  });

  it("warns when the preset in use still misses its key or its download, and on no other row", async () => {
    home.presets = { ...home.presets, inUse: "deepgram" };
    await show("home");
    expect(presetRow("deepgram").querySelector('[role="alert"]')!.textContent).toBe("No key");
    expect(says(presetRow("deepgram"))).toContain("hears, ");
    expect(presetRow("gemini").querySelector('[role="alert"]')).toBeNull();
    await savedElsewhere({ callService: "local" }, { inUse: "computer" });
    expect(presetRow("computer").querySelector('[role="alert"]')!.textContent).toBe("Not downloaded");
    expect(document.querySelectorAll('[data-voice-preset] [role="alert"]')).toHaveLength(1);
  });

  it("says on a person's own preset how much it still has to download, and warns instead once it is in use", async () => {
    const evenings: WirePreset = { ...mix("evenings", "Evenings"), needs: [{ kind: "download", model: "kokoro", downloads: ["kokoro"], bytes: 65_000_000 }] };
    home.presets = { ...home.presets, own: [evenings, mix("mornings", "Mornings")] };
    await show("home");
    expect(presetRow("evenings").textContent).toContain("65 MB to download");
    expect(presetRow("mornings").textContent).not.toContain("download");
    await savedElsewhere({}, { inUse: "evenings" });
    expect(presetRow("evenings").querySelector('[role="alert"]')!.textContent).toBe("Not downloaded");
    expect(presetRow("evenings").textContent).not.toContain("65 MB");
  });

  it("keeps a way to the services that only hear for dictation", async () => {
    home.services.push(service("groq", false, true, ["hearing"]));
    await show("home");
    const dictation = document.querySelector('[data-settings-block="voice-dictation-use"]')!;
    await press(dictation.querySelector('[data-voice-service="groq"]')!);
    expect(document.querySelector("[data-voice-page]")!.getAttribute("data-voice-page")).toBe("groq");
  });
});

describe("dictation's one row on the Voice page", () => {
  const GROQ = { from: "groq", hasKey: true, rest: "listed", recommended: { id: "whisper-large-v3-turbo", name: "Whisper Large v3 Turbo" }, models: [] } as const;
  const NOVA_HEARS = { from: "deepgram", hasKey: true, rest: "ask", recommended: { id: "nova-3", name: "Nova-3" }, models: [] } as const;
  const followingCalls = { offers: [NOVA_HEARS, GROQ], now: { hears: { from: "deepgram" }, name: "Nova-3", needs: [] }, callsHear: { from: "deepgram", name: "Nova-3" } } as const;
  const row = () => document.querySelector('[data-settings-block="voice-dictation-use"] [data-setting-row]')!;
  const picker = () => row().querySelector<HTMLElement>("[data-voice-part-list]")!;
  const listed = (id: string) => document.querySelector<HTMLElement>(`[data-voice-part-list-row="${id}"]`)!;

  it("follows what hears on calls until the person picks something else, and names it", async () => {
    home.presets = { ...home.presets, inUse: "deepgram", dictation: followingCalls };
    await show("home");
    expect(row().querySelector("[data-row-title]")!.textContent).toBe("Hears");
    expect(picker().textContent).toBe("Same as calls");
    expect(says(row())).toBe("Dictation uses only this part. Now: Deepgram Nova-3.");
    await press(picker());
    expect(listed("same-as-calls").textContent).toBe("Same as callsDeepgram Nova-3");
    expect(listed("same-as-calls").getAttribute("aria-selected")).toBe("true");
    expect(listed("deepgram").getAttribute("aria-selected")).toBe("false");
  });

  it("saves a pick of its own, and goes back to following calls when asked", async () => {
    home.presets = { ...home.presets, inUse: "deepgram", dictation: followingCalls };
    await show("home");
    await press(picker());
    home.presets = { ...home.presets, dictation: { ...followingCalls, now: { hears: { from: "groq", model: "whisper-large-v3-turbo" }, name: "Whisper Large v3 Turbo", needs: [] } } };
    await press(listed("groq"));
    expect(home.saved.at(-1)).toEqual({ dictationHears: { from: "groq", model: "whisper-large-v3-turbo" } });
    expect(picker().textContent).toBe("Whisper Large v3 Turbo");
    await press(picker());
    expect(listed("groq").getAttribute("aria-selected")).toBe("true");
    home.presets = { ...home.presets, dictation: followingCalls };
    await press(listed("same-as-calls"));
    expect(home.saved.at(-1)).toEqual({ dictationHears: null });
    expect(picker().textContent).toBe("Same as calls");
  });

  it("can be picked by keyboard alone", async () => {
    home.presets = { ...home.presets, inUse: "deepgram", dictation: followingCalls };
    await show("home");
    await press(picker());
    const key = async (name: string) => { await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); }); await settle(); };
    await key("End");
    await key("Enter");
    expect(home.saved.at(-1)).toEqual({ dictationHears: { from: "groq", model: "whisper-large-v3-turbo" } });
  });

  it("warns as the part it follows does when that part has no key, and leads to the key", async () => {
    home.services.push(service("groq", false, true, ["hearing"]));
    home.services = home.services.map((one) => (one.id === "groq" ? { ...one, configured: false } : one));
    home.presets = { ...home.presets, inUse: "daily", own: [mix("daily", "Daily calls")], dictation: { offers: [{ ...GROQ, hasKey: false }], now: { hears: { from: "groq" }, name: "Whisper Large v3 Turbo", needs: [{ kind: "key", service: "groq" }] }, callsHear: { from: "groq", name: "Whisper Large v3 Turbo" } } };
    await show("home");
    expect(picker().textContent).toBe("Same as calls");
    expect(says(row())).toBe("Groq needs a key before it can hear.");
    await press(row().querySelector('[data-voice-part-add-key="groq"]')!);
    expect(document.querySelector("[data-voice-page]")!.getAttribute("data-voice-page")).toBe("groq");
  });

  it("asks for a model, and no longer offers to follow calls, while a live voice holds the calls and dictation has no pick", async () => {
    home.presets = { ...home.presets, inUse: "gemini", dictation: { offers: [GROQ], now: null } };
    await show("home");
    expect(picker().textContent).toBe("Choose model");
    expect(says(row())).toBe("A live voice can't do dictation, so dictation has its own.");
    await press(picker());
    expect(listed("same-as-calls")).toBeNull();
    expect(listed("groq")).not.toBeNull();
  });

  it("offers this phone in the phone app's list, as that phone's own choice, until another one is picked", async () => {
    document.documentElement.dataset.mobileApp = "android";
    const never = () => () => {};
    registerPhoneVoice({ os: "android", speech: { speechStart: async () => {}, speechStop: async () => {}, onSpeechTranscript: never, onSpeechEnd: never }, secrets: { get: async () => null, set: async () => {}, remove: async () => {} }, openSettings: async () => {} });
    try {
      home.presets = { ...home.presets, inUse: "deepgram", dictation: followingCalls };
      await show("home");
      await press(picker());
      expect(listed("this-phone").textContent).toBe("This phoneWorks without your home computer");
      expect([...document.querySelectorAll("[data-voice-part-list-row]")].slice(0, 2).map((one) => one.getAttribute("data-voice-part-list-row"))).toEqual(["same-as-calls", "this-phone"]);
      await press(listed("this-phone"));
      expect(picker().textContent).toBe("This phone");
      expect(says(row())).toBe("Works without your home computer");
      expect(home.saved).toEqual([]);
      expect(voicePrefs().dictateThrough).toBe("this-device");
      await press(picker());
      expect(listed("this-phone").getAttribute("aria-selected")).toBe("true");
      await press(listed("same-as-calls"));
      expect(voicePrefs().dictateThrough).toBe("service");
      expect(picker().textContent).toBe("Same as calls");
    } finally {
      registerPhoneVoice(null);
      setVoicePrefs({ dictateThrough: "service" });
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("says nothing can hear while no preset is in use for calls", async () => {
    home.presets = { ...home.presets, inUse: null, dictation: { offers: [GROQ], now: null } };
    await show("home");
    expect(picker().textContent).toBe("Same as calls");
    expect(says(row())).toBe("Calls and dictation can't hear you until this part has a model.");
  });
});

describe("the Voice page", () => {
  it.each(["/api/voice/presets", "/api/voice/local", "/api/voice/services"])("says once that %s could not be read, and shows the presets after Try again", async (path) => {
    notAnswering = path;
    await show("home");
    const tryAgain = () => [...document.querySelectorAll("button")].filter((button) => button.textContent === "Try again");
    expect(document.body.textContent).toContain("Couldn't load this.");
    expect(document.body.textContent).not.toContain("Gemini Live");
    expect(tryAgain()).toHaveLength(1);

    notAnswering = null;
    await press(tryAgain()[0]!);
    expect(document.body.textContent).toContain("Gemini Live");
    expect(document.body.textContent).not.toContain("Couldn't load this.");
  });

  it("offers Try again on the page of a dictation service that could not be read", async () => {
    home.services.push(service("groq", false, true, ["hearing"]));
    notAnswering = "/api/voice/services";
    await show("groq");
    expect(document.body.textContent).toContain("Couldn't load this.");

    notAnswering = null;
    await press([...document.querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    expect(document.querySelector("[data-voice-page]")!.getAttribute("data-voice-page")).toBe("groq");
  });

  it("opens on the page of the service a notice elsewhere led to", async () => {
    openVoiceService("deepgram");
    await show("home");
    expect(thinksWith().textContent).toBe("Claude Haiku 5.5");
  });
});

describe("the settings for every service", () => {
  it("save the pause a person picks and show it", async () => {
    await show("home");
    expect(select("voice-pause").textContent).toBe("Normal");
    const { options } = await listOf("voice-pause");
    expect(options.map((option) => option.textContent)).toEqual(["Short", "Normal", "Long"]);
    await press(options[2]!);
    expect(home.saved).toEqual([{ pause: "patient" }]);
    expect(select("voice-pause").textContent).toBe("Long");
    await choose("voice-pause", "Short");
    expect(home.voice.pause).toBe("eager");
  });

  it("add words with Enter or a comma, remove one, and save the whole list each time", async () => {
    await show("home");
    const row = () => rowTitled("Words to know");
    const edit = () => row().querySelector<HTMLButtonElement>("[data-voice-words-edit]")!;
    const box = () => row().querySelector<HTMLInputElement>("[data-voice-words-box] input")!;
    const chips = () => [...row().querySelectorAll("[data-voice-word]")].map((chip) => chip.textContent);
    expect(edit().textContent).toBe("Add words");
    expect(row().querySelector("[data-voice-words-count]")).toBeNull();
    await press(edit());
    expect(edit().textContent).toBe("Done");
    expect(says(row())).toBe("Press enter or a comma after each one.");
    await type(box(), "Marlow,");
    expect(chips()).toEqual(["Marlow"]);
    expect(box().value).toBe("");
    await type(box(), "Pell Street");
    await act(async () => { box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await settle();
    expect(chips()).toEqual(["Marlow", "Pell Street"]);
    await type(box(), "Kestrel CI, nightly build, half");
    expect(chips()).toEqual(["Marlow", "Pell Street", "Kestrel CI", "nightly build"]);
    expect(box().value).toBe(" half");
    await press(row().querySelector('[aria-label="Remove Pell Street"]')!);
    expect(chips()).toEqual(["Marlow", "Kestrel CI", "nightly build"]);
    await press(edit());
    expect(home.voice.words).toEqual(["Marlow", "Kestrel CI", "nightly build", "half"]);
    expect(home.saved.map((patch) => (patch as { words: string[] }).words.length)).toEqual([1, 2, 4, 3, 4]);
    expect(row().querySelector("[data-voice-words-box]")).toBeNull();
    expect(row().querySelector("[data-voice-words-count]")!.textContent).toBe("4 words");
    expect(edit().textContent).toBe("Edit");
    expect(says(row())).toBe("Names and words to get right.");
  });

  it("take a list saved elsewhere into the open box, keep the half-typed word, and add the next word to that list", async () => {
    home.voice.words = ["Marlow", "Pell Street"];
    await show("home");
    const row = () => rowTitled("Words to know");
    const box = () => row().querySelector<HTMLInputElement>("[data-voice-words-box] input")!;
    const chips = () => [...row().querySelectorAll("[data-voice-word]")].map((chip) => chip.textContent);
    await press(row().querySelector("[data-voice-words-edit]")!);
    await type(box(), "Kest");
    await savedElsewhere({ words: ["Nova", "Quill", "Brightwater"] });
    expect(chips()).toEqual(["Nova", "Quill", "Brightwater"]);
    expect(row().querySelector("[data-voice-words-count]")!.textContent).toBe("3 words");
    expect(box().value).toBe("Kest");
    await type(box(), "Kestrel CI,");
    expect(home.voice.words).toEqual(["Nova", "Quill", "Brightwater", "Kestrel CI"]);
    expect(chips()).toEqual(["Nova", "Quill", "Brightwater", "Kestrel CI"]);
  });

  it("say plainly when a word is over 50 letters or the list holds 100 words, and save neither", async () => {
    home.voice.words = Array.from({ length: 99 }, (_, at) => `word ${at}`);
    await show("home");
    const row = () => rowTitled("Words to know");
    const box = () => row().querySelector<HTMLInputElement>("[data-voice-words-box] input")!;
    await press(row().querySelector("[data-voice-words-edit]")!);
    await type(box(), "x".repeat(51));
    expect(says(row())).toBe("A name or word can be 50 letters at most.");
    await press(row().querySelector("[data-voice-words-edit]")!);
    expect(row().querySelector("[data-voice-words-box]")).not.toBeNull();
    expect(home.saved).toEqual([]);
    await type(box(), `${"x".repeat(50)},`);
    expect(row().querySelector("[data-voice-words-count]")!.textContent).toBe("100 words");
    expect(says(row())).toBe("Press enter or a comma after each one.");
    await type(box(), "one more");
    expect(says(row())).toBe("That's 100 words, the most Tako keeps. Remove one to add another.");
    await act(async () => { box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await settle();
    expect(home.voice.words).toHaveLength(100);
    expect(box().value).toBe("one more");
  });

  it("say where a setting has no effect only while that service is the one in use", async () => {
    home.voice.callService = "xai";
    home.presets = { ...home.presets, inUse: "xai" };
    await show("home");
    const pause = () => says(rowOf("voice-pause"));
    const words = () => says(rowTitled("Words to know"));
    expect(pause()).toBe("How long a call waits after you stop talking. No effect on Grok (xAI) calls.");
    expect(words()).toBe("Names and words to get right.");
    await savedElsewhere({ callService: "openai" }, { inUse: "openai" });
    expect(pause()).toBe("How long a call waits after you stop talking.");
    expect(words()).toBe("Names and words to get right. No effect on OpenAI calls.");
    await savedElsewhere({ callService: "deepgram" }, { inUse: "deepgram" });
    expect(pause()).toBe("How long a call waits after you stop talking.");
    expect(words()).toBe("Names and words to get right.");
  });

  it("treat a call service left behind by a preset deleted elsewhere as nothing in use", async () => {
    home.voice.callService = "xai";
    await show("home");
    expect(says(rowOf("voice-pause"))).toBe("How long a call waits after you stop talking.");
    expect(noneInUse()).toBe("No preset is in use, so calls can't start.");
    expect(inUseOnThePage()).toEqual([]);
  });

  it("follow a model picked elsewhere that does not take the words", async () => {
    home.voice.callService = "gemini";
    home.presets = { ...home.presets, inUse: "gemini" };
    await show("home");
    const words = () => says(rowTitled("Words to know"));
    expect(words()).toBe("Names and words to get right.");
    home.services = home.services.map((one) => (one.id === "gemini" ? { ...one, acts: { ...one.acts, wordsInCalls: false } } : one));
    await savedElsewhere({ models: { gemini: { answering: "gemini-4-live" } } });
    expect(words()).toBe("Names and words to get right. No effect on Google Gemini calls.");
  });

  it("say it in one note when neither the calls nor the dictation in use take the words", async () => {
    home.voice.callService = "openai";
    home.presets = { ...home.presets, inUse: "openai" };
    home.services = home.services.map((one) => (one.id === "deepgram" ? { ...one, acts: { ...one.acts, wordsInDictation: false } } : one));
    await show("home");
    expect(says(rowTitled("Words to know"))).toBe("Names and words to get right. No effect with the services in use.");
    await savedElsewhere({ callService: "deepgram" }, { inUse: "deepgram" });
    expect(says(rowTitled("Words to know"))).toBe("Names and words to get right. No effect on Deepgram dictation.");
  });
});
