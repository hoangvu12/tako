// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ElevenLabsAgentState, ModelUse, VoiceModel, VoiceModels, VoiceServiceId, VoiceServiceStatus, VoiceSettings } from "../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import { openVoiceService } from "@/lib/open-settings";
import type { ConfigStatus } from "@/state/config-status";
import { StoreProvider, useStore } from "@/state/store";
import { SubPageContext } from "../../ListRows";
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
  saved: unknown[];
}

let home: Home;
let root: Root;
let tellThePage: (config: ConfigStatus) => void;

const service = (id: VoiceServiceStatus["id"], calls: boolean, dictation: boolean, models: ModelUse[], acts: Acts = EVERYWHERE): VoiceServiceStatus =>
  ({ id, calls, dictation, configured: true, last4: "9f2c", models, acts });

function freshHome(): Home {
  return {
    voice: { callService: "deepgram", dictationService: "deepgram", language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null },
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
    saved: [],
  };
}

function modelsAnswer(id: VoiceServiceId, use: ModelUse): VoiceModels {
  if (id === "elevenlabs" && use !== "hearing" && home.agent.agent?.whose === "own") return { setInAgent: { id: home.agent.agent.id, name: home.agent.agent.name } };
  const offered = home.offered[`${id}/${use}`]!, recommended = offered[0]!, picked = home.voice.models[id]?.[use] ?? null;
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
  const models = /^\/api\/voice\/services\/([\w-]+)\/models\/(\w+)$/.exec(path);
  if (models) return (home.listWaitsFor ?? Promise.resolve()).then(() => Response.json(modelsAnswer(models[1] as VoiceServiceId, models[2] as ModelUse)));
  if (path === "/api/voice/services") return Response.json({ services: home.services });
  if (path === "/api/voice/settings" && method === "PATCH") {
    saveSettings(JSON.parse(String(init!.body)));
    return Response.json({ voice: home.voice });
  }
  if (path === "/api/voice/local") return Response.json({ available: false, size: 0, model: { phase: "missing" }, speeds: { kind: "words" }, voices: [], defaultVoice: "" });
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
    tellThePage = (config) => dispatch({ type: "configStatus", config });
    tellThePage({ voice: home.voice } as ConfigStatus);
  }, [dispatch]);
  if (!state.config) return null;
  return createElement(SubPageContext.Provider, { value: { at, open, back: () => {} } }, at ? voiceSubPage(at) : createElement(VoiceHome, null, null));
}

async function show(page: "home" | VoiceServiceId): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Shown, { first: page === "home" ? undefined : `voice-service:${page}` }))));
  await settle();
}

async function savedElsewhere(change: Partial<VoiceSettings>): Promise<void> {
  home.voice = { ...home.voice, ...change };
  await act(async () => tellThePage({ voice: home.voice } as ConfigStatus));
  await settle();
}

const select = (name: string) => document.querySelector<HTMLButtonElement>(`[data-settings-select="${name}"]`)!;
const rowOf = (name: string) => select(name).closest("[data-setting-row]")!;
const rowTitled = (title: string) => [...document.querySelectorAll("[data-setting-row]")].find((row) => row.querySelector("[data-row-title]")?.textContent === title)!;
const says = (row: Element) => row.querySelector("[data-row-hint]")?.textContent ?? "";
const openList = () => document.querySelector<HTMLElement>('[role="listbox"]:not([inert])')!;
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };

async function listOf(name: string): Promise<{ headings: string[]; options: HTMLElement[] }> {
  await press(select(name));
  return {
    headings: [...openList().querySelectorAll("[data-select-heading]")].map((heading) => [...heading.children].map((part) => part.textContent).join(" | ")),
    options: [...openList().querySelectorAll<HTMLElement>('[role="option"]')],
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
  setLocale("en");
  home = freshHome();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("a service's model rows", () => {
  it("list Deepgram's answering models under their price, mark the tested one and tick the one in use", async () => {
    home.voice.models = { deepgram: { answering: "gpt-5.5" } };
    await show("deepgram");
    expect(rowOf("voice-model-answering").querySelector("[data-row-title]")!.textContent).toBe("Answering model");
    expect(select("voice-model-answering").textContent).toBe("GPT-5.5");
    const { headings, options } = await listOf("voice-model-answering");
    expect(headings).toEqual(["Standard | $0.075 a minute", "Advanced | $0.163 a minute", "Other"]);
    expect(options.map((option) => option.textContent)).toEqual(["Claude Haiku 5.5Recommended", "GPT-6 Luna", "GPT-5.5", "GPT-9 New"]);
    expect(options.map((option) => option.getAttribute("aria-selected"))).toEqual(["false", "false", "true", "false"]);
  });

  it("save the model a person picks and show it, and go back to the recommended one", async () => {
    await show("deepgram");
    expect(select("voice-model-answering").textContent).toBe("Claude Haiku 5.5");
    await choose("voice-model-answering", "GPT-6 Luna");
    expect(home.saved).toEqual([{ models: { deepgram: { answering: "gpt-6-luna" } } }]);
    expect(select("voice-model-answering").textContent).toBe("GPT-6 Luna");
    await choose("voice-model-hearing", "Nova 2");
    expect(home.voice.models).toEqual({ deepgram: { answering: "gpt-6-luna", hearing: "nova-2" } });
    expect(select("voice-model-hearing").textContent).toBe("Nova 2");
    await choose("voice-model-answering", "Claude Haiku 5.5");
    expect(home.saved.at(-1)).toEqual({ models: { deepgram: { answering: null } } });
    expect(select("voice-model-answering").textContent).toBe("Claude Haiku 5.5");
  });

  it("say that the saved model is no longer offered until the person picks again, even the one shown", async () => {
    home.voice.models = { deepgram: { answering: "gpt-4o-mini", hearing: "nova-1" } };
    await show("deepgram");
    expect(says(rowOf("voice-model-answering"))).toBe("gpt-4o-mini is no longer offered. Calls use the recommended model.");
    expect(says(rowOf("voice-model-hearing"))).toBe("nova-1 is no longer offered. Dictation uses the recommended model.");
    expect(rowOf("voice-model-answering").querySelector('[role="alert"]')).not.toBeNull();
    expect(select("voice-model-answering").textContent).toBe("Claude Haiku 5.5");
    await choose("voice-model-answering", "Claude Haiku 5.5");
    expect(home.voice.models).toEqual({ deepgram: { hearing: "nova-1" } });
    expect(says(rowOf("voice-model-answering"))).toBe("Answers on the call and hands work to your bot.");
    expect(says(rowOf("voice-model-hearing"))).toContain("nova-1 is no longer offered.");
  });

  it("keep the saved model and offer the recommended one when the list can't be read, and read it again on Try again", async () => {
    home.voice.models = { gemini: { answering: "gemini-4-live" } };
    home.unreadable.add("gemini/answering");
    await show("gemini");
    const row = () => rowOf("voice-model-answering");
    expect(row().querySelector("[data-row-title]")!.textContent).toBe("Model");
    expect(says(row())).toBe("Couldn't load the model list. Calls keep this model.");
    expect(select("voice-model-answering").textContent).toBe("gemini-4-live");
    const { options } = await listOf("voice-model-answering");
    expect(options.map((option) => option.textContent)).toEqual(["Gemini Live 1Recommended", "gemini-4-live"]);
    await press(select("voice-model-answering"));
    home.unreadable.clear();
    await press([...row().querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    expect(says(row())).toBe("Hears you and answers out loud.");
    expect(select("voice-model-answering").textContent).toBe("Gemini 4 Live");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).not.toContain("Try again");
  });

  it("say that the saved model is no longer offered, not that the list can't be read, when both are so", async () => {
    home.voice.models = { gemini: { answering: "gemini-3.8-live" } };
    home.unreadable.add("gemini/answering");
    home.knownGone.add("gemini-3.8-live");
    await show("gemini");
    const row = () => rowOf("voice-model-answering");
    expect(says(row())).toBe("gemini-3.8-live is no longer offered. Calls use the recommended model.");
    expect(select("voice-model-answering").textContent).toBe("Gemini Live 1");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).toContain("Try again");
  });

  it("show the list that Try again read, also when the person picked from the short list before it arrived", async () => {
    home.voice.models = { gemini: { answering: "gemini-4-live" } };
    home.unreadable.add("gemini/answering");
    await show("gemini");
    const row = () => rowOf("voice-model-answering");
    home.unreadable.clear();
    let arrive!: () => void;
    home.listWaitsFor = new Promise<void>((resolve) => { arrive = resolve; });
    await press([...row().querySelectorAll("button")].find((button) => button.textContent === "Try again")!);
    await choose("voice-model-answering", "Gemini Live 1");
    expect(home.voice.models).toEqual({ gemini: {} });
    arrive();
    await settle();
    expect(says(row())).toBe("Hears you and answers out loud.");
    expect(select("voice-model-answering").textContent).toBe("Gemini Live 1");
    expect([...row().querySelectorAll("button")].map((button) => button.textContent)).not.toContain("Try again");
  });

  it("follow a model saved in another window or by a bot, and say so when that one is not offered", async () => {
    await show("deepgram");
    await savedElsewhere({ models: { deepgram: { answering: "gpt-6-luna" } } });
    expect(select("voice-model-answering").textContent).toBe("GPT-6 Luna");
    await savedElsewhere({ models: { deepgram: { answering: "gpt-4o-mini" } } });
    expect(select("voice-model-answering").textContent).toBe("Claude Haiku 5.5");
    expect(says(rowOf("voice-model-answering"))).toBe("gpt-4o-mini is no longer offered. Calls use the recommended model.");
    await savedElsewhere({ models: {} });
    expect(says(rowOf("voice-model-answering"))).toBe("Answers on the call and hands work to your bot.");
  });

  it("offer no picker for the two call models of a person's own ElevenLabs agent, and say where they are set", async () => {
    home.agent = { agent: { whose: "own", id: "front-desk", name: "Front desk" }, check: { ok: true }, takoAgent: false };
    home.voice.callService = "elevenlabs";
    await show("elevenlabs");
    expect(select("voice-model-answering")).toBeNull();
    expect(select("voice-model-voice")).toBeNull();
    expect(rowTitled("Answering model").textContent).toContain("Set in “Front desk”");
    expect(rowTitled("Voice model").textContent).toContain("Set in “Front desk”");
    expect(select("voice-model-hearing").textContent).toBe("Scribe v2 Realtime");
    const calls = document.querySelector('[data-settings-block="voice-use-calls"]')!;
    expect(calls.querySelector("[data-settings-footnote]")!.textContent).toBe("“Front desk” is your own agent, so these two are changed at ElevenLabs.Open ElevenLabs");
  });

  it("follow an ElevenLabs agent picked on another computer", async () => {
    home.voice = { ...home.voice, callService: "elevenlabs", elevenLabsAgent: "tako-agent" };
    await show("elevenlabs");
    expect(select("voice-model-answering").textContent).toBe("GLM 5.2");
    home.agent = { agent: { whose: "own", id: "front-desk", name: "Front desk" }, check: { ok: true }, takoAgent: false };
    await savedElsewhere({ elevenLabsAgent: "front-desk" });
    expect(document.querySelector('[data-settings-block="voice-use-calls"]')!.textContent).toContain("“Front desk” is your own agent");
    expect(rowTitled("Answering model").textContent).toContain("Set in “Front desk”");
  });

  it("offer both call models with the agent Tako made", async () => {
    await show("elevenlabs");
    expect(["answering", "voice"].map((use) => document.querySelector(`[data-settings-select="voice-model-${use}"]`)?.textContent)).toEqual(["GLM 5.2", "Eleven v4 Turbo"]);
    expect(document.querySelector('[data-settings-block="voice-use-calls"] [data-settings-footnote]')!.textContent).toBe("Tako saves these two in its agent “Tako” in your ElevenLabs account.");
  });
});

describe("the Voice page", () => {
  it("opens on the page of the service a notice elsewhere led to", async () => {
    openVoiceService("deepgram");
    await show("home");
    expect(document.querySelector('[data-settings-select="voice-model-answering"]')?.textContent).toBe("Claude Haiku 5.5");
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
    await show("home");
    const pause = () => says(rowOf("voice-pause"));
    const words = () => says(rowTitled("Words to know"));
    expect(pause()).toBe("How long a call waits after you stop talking. No effect on Grok (xAI) calls.");
    expect(words()).toBe("Names and words to get right.");
    await choose("voice-calls", "OpenAI");
    expect(pause()).toBe("How long a call waits after you stop talking.");
    expect(words()).toBe("Names and words to get right. No effect on OpenAI calls.");
    await choose("voice-calls", "Deepgram");
    expect(pause()).toBe("How long a call waits after you stop talking.");
    expect(words()).toBe("Names and words to get right.");
  });

  it("follow a model picked elsewhere that does not take the words", async () => {
    home.voice.callService = "gemini";
    await show("home");
    const words = () => says(rowTitled("Words to know"));
    expect(words()).toBe("Names and words to get right.");
    home.services = home.services.map((one) => (one.id === "gemini" ? { ...one, acts: { ...one.acts, wordsInCalls: false } } : one));
    await savedElsewhere({ models: { gemini: { answering: "gemini-4-live" } } });
    expect(words()).toBe("Names and words to get right. No effect on Google Gemini calls.");
  });

  it("say it in one note when neither the calls nor the dictation in use take the words", async () => {
    home.voice.callService = "openai";
    home.services = home.services.map((one) => (one.id === "deepgram" ? { ...one, acts: { ...one.acts, wordsInDictation: false } } : one));
    await show("home");
    expect(says(rowTitled("Words to know"))).toBe("Names and words to get right. No effect with the services in use.");
    await choose("voice-calls", "Deepgram");
    expect(says(rowTitled("Words to know"))).toBe("Names and words to get right. No effect on Deepgram dictation.");
  });
});
