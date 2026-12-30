// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { isACopyingModel } from "../../../../../../../packages/shared/own-voices";
import type { SpeedChoice, Voice } from "../../../../../../../packages/shared/voice-services";
import { isVoiceSpeed, SPEEDS_TAKEN } from "../../../../../../../packages/shared/voice-speeds";
import type { VoiceListId, VoicesInUse } from "../../../../../../../packages/shared/wire";
import { currentLink } from "@/lib/call/link";
import { openStandInCall, type StandInLink } from "@/lib/call/stand-in";
import { setLocale } from "@/lib/i18n";
import { OtherDeviceContext } from "@/lib/other-device";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Bot } from "@/state/store";
import { VoiceChatCard } from "@/components/organisms/bot-panel/DetailsTab";
import { CallGear } from "./CallGear";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const NORMAL_ONLY: SpeedChoice = { kind: "stops", stops: [1] };
const voices = (...names: string[]): Voice[] => names.map((name) => ({ id: name.toLowerCase(), name }));
const ELEVENLABS: VoicesInUse = { list: "elevenlabs", speeds: NORMAL_ONLY, voices: voices("Rachel", "Adam"), usual: "rachel" };
const OPENAI: VoicesInUse = { list: "openai-speaking", speeds: SPEEDS_TAKEN.openaiSpeaking, voices: voices("Marin", "Cedar"), usual: "marin" };

let root: Root;
let store: ReturnType<typeof useStore>;
let bot: Bot;
let voicesAnswer: () => Response | Promise<Response>;
let voicesThere: () => Response | Promise<Response>;

const settle = () => act(async () => { for (let turn = 0; turn < 6; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
const shownBot = () => store.state.bots.find(({ id }) => id === bot.id);

function Shown({ link }: { link?: StandInLink }) {
  store = useStore();
  const { state, dispatch } = store;
  useEffect(() => dispatch({ type: "hydrate", bots: [bot], computerControl: {} }), [dispatch]);
  const shown = shownBot();
  if (!shown || !state.config) return null;
  return link ? createElement(CallGear, { bot: shown, link }) : createElement(VoiceChatCard, { bot: shown, patch: (patch) => dispatch({ type: "updateBot", botId: bot.id, patch }) });
}

async function speaksWith({ list, speeds }: Pick<VoicesInUse, "list" | "speeds">, answer: () => Response | Promise<Response>, hasKey = true): Promise<void> {
  voicesAnswer = answer;
  await act(async () => store.dispatch({ type: "configStatus", config: { voice: { callService: list === "openai-speaking" ? "openai" : list === "kokoro" || isACopyingModel(list) ? "local" : list, speaks: { list, speeds, hasKey } } } as ConfigStatus }));
  await settle();
}
const answered = (inUse: VoicesInUse) => () => Response.json({ inUse });

async function show(inUse: VoicesInUse, link?: StandInLink): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(OtherDeviceContext, { value: bot.device ? { ...bot.device, offline: false } : null }, createElement(Shown, { link })))));
  await speaksWith(inUse, answered(inUse));
}

const text = () => document.body.textContent ?? "";
const opener = () => document.querySelector<HTMLElement>("[data-voice-open]");
const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
const checked = () => radios().filter((radio) => radio.getAttribute("aria-checked") === "true").map(({ textContent }) => textContent);
const press = async (target: HTMLElement) => { await act(async () => target.click()); await settle(); };
const slider = () => document.querySelector<HTMLInputElement>('input[type="range"]');
const slideTo = async (place: number) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider(), String(place));
    slider()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const pick = async (name: string) => {
  await press(opener()!);
  await press(radios().find(({ textContent }) => textContent === name)!);
};

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  voicesThere = () => new Promise<Response>(() => {});
  bot = { id: "ada", threadId: "thread-ada", name: "Ada", title: "", description: "", color: "green", notifications: true, unread: false, messages: [], modelSelection: { instanceId: "claude", model: "m" } };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    if (String(input) === "/api/voice/presets/in-use/voices") return voicesAnswer();
    if (String(input) === "/api/voice/presets/in-use/voices?onDevice=workshop") return voicesThere();
    if (String(input) === "/api/voice/local") return Response.json({ available: false, size: 0, model: { phase: "missing" }, models: [], program: { bytes: 0 }, speeds: { kind: "words" }, voices: [], defaultVoice: "" });
    return new Promise<Response>(() => {});
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => { currentLink()?.hangUp(); root.unmount(); });
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("a bot's voice on its page", () => {
  it("is kept for each list of voices, and comes back when the person switches back", async () => {
    await show(ELEVENLABS);
    expect(opener()!.textContent).toBe("Rachel");
    await pick("Adam");
    expect(opener()!.textContent).toBe("Adam");
    await speaksWith(OPENAI, answered(OPENAI));
    expect(opener()!.textContent).toBe("Marin");
    await pick("Cedar");
    await speaksWith(ELEVENLABS, answered(ELEVENLABS));
    expect(opener()!.textContent).toBe("Adam");
    await speaksWith(OPENAI, answered(OPENAI));
    expect(opener()!.textContent).toBe("Cedar");
    expect(shownBot()!.voices).toEqual({ elevenlabs: "adam", "openai-speaking": "cedar" });
  });

  const MINE = { id: "own-1", name: "My voice", madeWith: "pokka-mini", madeAt: 1, worksWith: ["pokka-mini"], recording: null, usedBy: [] } as const;
  const POKKA: VoicesInUse = { list: "pokka-mini", speeds: NORMAL_ONLY, voices: voices("Maya", "Noah"), usual: "maya", own: { voices: [MINE], canSpeak: true, model: "Pokka Mini" } };
  it("can be one the person made, and a ready-made one takes its place again", async () => {
    bot.voices = { "pokka-mini": "noah" };
    await show(POKKA);
    await press(opener()!);
    await press(radios().find(({ textContent }) => textContent!.startsWith("My voice"))!);
    expect(opener()!.textContent).toBe("My voice");
    await pick("Noah");
    expect(opener()!.textContent).toBe("Noah");
    expect(shownBot()!.voices).toEqual({ "pokka-mini": "noah" });
  });

  it.each([
    { missing: "own-voice-away", says: "Your own voice can't be reached. Maya speaks instead." },
    { missing: "own-voice-gone", says: "Your own voice was deleted. Maya speaks instead." },
  ] as const)("says that another one speaks where the person's own is missing: $missing", async ({ missing, says }) => {
    bot.voices = { own: "own-9" };
    await show({ ...POKKA, own: { ...POKKA.own!, fromElsewhere: [{ id: "own-9", missing }] } });
    expect(text()).toContain(says);
    expect(opener()!.textContent).toBe("Pick a voice");
    await press(opener()!);
    expect(checked()).toEqual([]);
  });

  it("names the person's own that another computer brought", async () => {
    bot.voices = { own: "own-9" };
    await show({ ...POKKA, own: { ...POKKA.own!, fromElsewhere: [{ id: "own-9", name: "Ada", canSpeak: true }] } });
    expect(opener()!.textContent).toBe("Ada");
    expect(text()).toContain("One of your own voices.");
  });

  it("is listed with the app's own language first, then by name, and Female before Male in each", async () => {
    const named = (name: string, language: string): Voice => ({ id: name, name, languages: [language] });
    const listed = [named("German, Male", "de"), named("English (US), Male", "en"), named("English (US), Female", "en"), named("French, Female", "fr"), named("English (UK), Male 10", "en"), named("English (UK), Male 2", "en"), named("English (UK), Female", "en"), named("Arabic, Female", "ar")];
    await show({ ...POKKA, voices: listed, usual: listed[0]!.id, own: { voices: [], canSpeak: true, model: "Pokka Mini" } });
    await press(opener()!);
    expect(radios().map(({ textContent }) => textContent)).toEqual(["English (US)Female", "English (US)Male", "English (UK)Female", "English (UK)Male 2", "English (UK)Male 10", "Arabic, Female", "French, Female", "German, Male"].map((name) => name.replace(", ", "")));
  });

  it("stays the person's own while calls speak with a model that can't use it", async () => {
    bot.voices = { own: "own-1" };
    const kokoro: VoicesInUse = { list: "kokoro", speeds: NORMAL_ONLY, voices: voices("Bella", "Nicole"), usual: "bella", own: { voices: [MINE], canSpeak: false, model: "Kokoro" } };
    await show(kokoro);
    expect(opener()!.textContent).toBe("Bella");
    await pick("Nicole");
    await speaksWith(POKKA, answered(POKKA));
    expect(opener()!.textContent).toBe("My voice");
  });

  it("is one made on the other computer the bot lives on, beside the ones made here", async () => {
    bot = { ...bot, device: { id: "workshop", name: "Workshop PC" }, voices: { own: "own-there" } };
    voicesThere = answered({ ...POKKA, own: { ...POKKA.own!, voices: [{ ...MINE, id: "own-there", name: "Holiday" }] } });
    await show(POKKA);
    expect(opener()!.textContent).toBe("Holiday");
    await press(opener()!);
    expect(radios().filter(({ textContent }) => /^(Holiday|My voice)/.test(textContent!))).toHaveLength(2);
  });

  it("is the one just made even when the list doesn't have it yet, and the window that makes it outlives a change of the model", async () => {
    const work = { id: "work-1", name: "My voice", model: "pokka-mini", models: [], askedBy: null, forBot: null, recording: { name: "My voice", seconds: 8, bars: [1], read: true, noisy: false }, state: { phase: "ready", voice: { ...MINE, id: "own-2" }, part: { from: 0, to: 8 }, words: null, otherParts: [] } };
    const others = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => (String(input) === "/api/voice/own" ? Response.json({ voices: [], works: [work] }) : others(input, init)));
    await show(POKKA);
    await press(opener()!);
    await press(document.querySelector<HTMLElement>("[data-voice-own-add]")!);
    await speaksWith({ ...POKKA, list: "pokka" }, () => new Promise(() => {}));
    expect(text()).toContain("Here’s your voice");
    await press([...document.querySelectorAll("button")].find(({ textContent }) => textContent === "Use for Ada")!);
    expect(shownBot()!.voices).toEqual({ own: "own-2" });
  });

  it("cannot be picked while the new list is read, and after a failure can be read again", async () => {
    await show(ELEVENLABS);
    let answer!: (response: Response) => void;
    await speaksWith(OPENAI, () => new Promise((resolve) => { answer = resolve; }));
    expect(text()).toContain("Loading voices");
    expect(text()).not.toContain("Rachel");
    expect(opener()).toBeNull();
    await act(async () => answer(Response.json({ inUse: { ...OPENAI, voices: [], usual: null, trouble: "network" } })));
    await settle();
    expect(text()).not.toContain("Loading voices");
    expect(opener()).toBeNull();
    voicesAnswer = answered(OPENAI);
    await press(document.querySelector<HTMLElement>("[data-voice-read-again]")!);
    expect(opener()!.textContent).toBe("Marin");
  });

  it("says that its voices could not be read, and lists them after Try again", async () => {
    await show(ELEVENLABS);
    await speaksWith(OPENAI, () => Response.json({ error: "The server is busy." }, { status: 500 }));
    expect(text()).toContain("Couldn't load the voices just now.");
    expect(opener()).toBeNull();
    voicesAnswer = answered(OPENAI);
    await press(document.querySelector<HTMLElement>("[data-voice-read-again]")!);
    expect(text()).not.toContain("Couldn't load the voices just now.");
    expect(opener()!.textContent).toBe("Marin");
  });

  it("shows the voice that speaks when the picked one is gone, and keeps the old pick", async () => {
    bot.voices = { elevenlabs: "deleted" };
    await show(ELEVENLABS);
    expect(opener()!.textContent).toBe("Rachel");
    expect(text()).toContain("The saved voice is no longer offered. Rachel speaks instead.");
    expect(shownBot()!.voices).toEqual({ elevenlabs: "deleted" });
  });

  it("says that the ElevenLabs agent's own voice speaks when the picked one is gone", async () => {
    bot.voices = { elevenlabs: "deleted" };
    await show({ ...ELEVENLABS, usual: null });
    expect(text()).toContain("The saved voice is no longer offered. The agent's own voice speaks instead.");
  });

  const OF_TWO_LANGUAGES: Voice[] = [{ id: "gleam", name: "Gleam", languages: ["en"] }, { id: "halo", name: "Halo", languages: ["en"] }, { id: "nuri", name: "Nuri", languages: ["de"] }];
  it.each([
    ["the picked voice where the service keeps it", "openai", { openai: "halo" }, "Halo", ["Halo", "Nuri"]],
    ["the usual voice where the service keeps it and none is picked", "openai", undefined, "Gleam", ["Gleam", "Nuri"]],
    ["a voice of the language where the service switches to one", "deepgram", { deepgram: "halo" }, "Nuri", ["Nuri"]],
  ] as const)("shows, in a language the voice is not listed for, %s", async (_what, list, picked, speaking, offered) => {
    bot.voices = picked;
    bot.voiceLanguage = "de";
    await show({ list, speeds: SPEEDS_TAKEN.openaiSpeaking, voices: OF_TWO_LANGUAGES, usual: "gleam" });
    expect(opener()!.textContent).toBe(speaking);
    await press(opener()!);
    expect(radios().map(({ textContent }) => textContent)).toEqual(offered);
    expect(checked()).toEqual([speaking]);
  });

  it("names no voice while the ElevenLabs agent's own one speaks", async () => {
    await show({ ...ELEVENLABS, usual: null });
    expect(opener()!.textContent).toBe("Pick a voice");
    expect(text()).toContain("The agent's own voice, until you pick one.");
  });

  it("has a number for its speed where the voice takes one, and only the normal one where it takes none", async () => {
    await show(ELEVENLABS);
    expect(text()).toContain("Normal speed only");
    expect(slider()).toBeNull();
    await speaksWith(OPENAI, answered(OPENAI));
    expect(slider()!.getAttribute("aria-valuetext")).toBe("1.0x");
    await slideTo(1.25);
    expect([slider()!.getAttribute("aria-valuetext"), shownBot()!.voiceSpeed]).toEqual(["1.25x", "1.25"]);
  });

  it("shows the nearest speed a voice takes and keeps the saved number for a voice that takes it", async () => {
    bot.voiceSpeed = "1.25";
    const flash: VoicesInUse = { ...ELEVENLABS, speeds: SPEEDS_TAKEN.elevenLabsFlash }, inWords: VoicesInUse = { ...ELEVENLABS, list: "gemini", speeds: { kind: "words" } };
    await show(flash);
    const shown = [slider()!.getAttribute("aria-valuetext")];
    for (const next of [inWords, OPENAI]) {
      await speaksWith(next, answered(next));
      shown.push(slider()!.getAttribute("aria-valuetext"));
    }
    expect(shown).toEqual(["1.2x", "Faster", "1.25x"]);
    expect(shownBot()!.voiceSpeed).toBe("1.25");
  });

  it("has no slider until the voice is known where its range depends on the voice, and the same one all along elsewhere", async () => {
    const deepgram: VoicesInUse = { list: "deepgram", speeds: SPEEDS_TAKEN.deepgramEnglish, usual: "alexis", voices: [...voices("Alexis"), { id: "marta", name: "Marta", languages: ["es"], speeds: SPEEDS_TAKEN.deepgramOtherLanguages }] };
    const held: Array<(answer: Response) => void> = [];
    const answeredLater = () => new Promise<Response>((resolve) => { held.push(resolve); });
    const answerWith = async (inUse: VoicesInUse) => { await act(async () => { for (const answer of held.splice(0)) answer(Response.json({ inUse })); }); await settle(); };
    bot.voices = { deepgram: "marta" };
    bot.voiceSpeed = "1.25";
    await show(ELEVENLABS);
    await speaksWith(deepgram, answeredLater);
    expect(slider()).toBeNull();
    expect(text()).toContain("Speed");
    await speaksWith(OPENAI, answeredLater);
    const whileLoading = slider()!.outerHTML;
    voicesAnswer = answered(OPENAI);
    await answerWith(OPENAI);
    expect(slider()!.outerHTML).toBe(whileLoading);
    await speaksWith(deepgram, answered(deepgram));
    await answerWith(deepgram);
    expect(text()).toContain("1.15x");
  });

  it("offers Slower, Normal and Faster where the speed is asked for in words, and saves each", async () => {
    await show({ ...ELEVENLABS, list: "gemini", speeds: { kind: "words" } });
    const picked = [];
    for (const place of [0, 1, 2]) {
      await slideTo(place);
      picked.push([slider()!.getAttribute("aria-valuetext"), isVoiceSpeed(shownBot()!.voiceSpeed)]);
    }
    expect(picked).toEqual([["Slower", true], ["Normal", true], ["Faster", true]]);
  });
});

describe("the voices in a running call", () => {
  const gear = async (picksFrom: VoiceListId | undefined, inUse: VoicesInUse) => {
    const link = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    link.show({ callId: "c1", service: "elevenlabs", picksFrom });
    await show(inUse, link);
  };
  const waits = () => document.querySelector("[data-voice-next-call]")?.textContent;
  const onTheLine = () => document.querySelector("[data-call-on-the-line]")?.textContent;

  it("name the service on the line with a built-in preset, and the person's own preset by its name", async () => {
    await gear("elevenlabs", ELEVENLABS);
    expect(onTheLine()).toBe("ElevenLabs");
    act(() => root.unmount());
    const link = openStandInCall({ botId: "ada", threadId: "thread-ada" });
    link.show({ callId: "c2", service: "elevenlabs", presetName: "Daily calls" });
    await show(ELEVENLABS, link);
    expect(onTheLine()).toBe("Daily calls");
  });

  it("say nothing until a pick is made that this call does not take", async () => {
    await gear("elevenlabs", ELEVENLABS);
    expect(checked()).toEqual(["Rachel"]);
    await press(radios()[1]!);
    expect(waits()).toBeUndefined();
    await speaksWith(OPENAI, answered(OPENAI));
    expect(waits()).toBeUndefined();
    await press(radios()[1]!);
    expect(waits()).toBe("Starts with the next call.");
  });

  it.each([["a voice", () => press(radios()[1]!)], ["a speed", () => slideTo(1.2)]])("say so for %s in a call whose service takes no pick", async (_what, pickIt) => {
    await gear(undefined, OPENAI);
    expect(waits()).toBeUndefined();
    await pickIt();
    expect(text().match(/Starts with the next call\./g)).toHaveLength(1);
  });

  it("name the one that speaks when the picked one is gone", async () => {
    bot.voices = { elevenlabs: "deleted" };
    await gear("elevenlabs", ELEVENLABS);
    expect(document.querySelector("[data-voice-now]")!.textContent).toBe("The saved voice is no longer offered. Rachel speaks instead.");
  });

  it("open with the picked one in view, and at the start of the list where it is among the first", async () => {
    const many = { ...ELEVENLABS, voices: voices(...Array.from({ length: 30 }, (_, nr) => `Voice${nr}`)) };
    bot.voices = { elevenlabs: "voice20" };
    await gear("elevenlabs", many);
    const list = document.querySelector<HTMLElement>("[data-voice-grid]")!, placeOfThePicked = Math.floor(20 / 2) * 52;
    expect(list.scrollTop).toBeLessThanOrEqual(placeOfThePicked);
    expect(list.scrollTop + parseFloat(list.style.height)).toBeGreaterThanOrEqual(placeOfThePicked + 48);
    await act(async () => root.unmount());
    bot.voices = { elevenlabs: "voice3" };
    await gear("elevenlabs", many);
    expect(document.querySelector("[data-voice-grid]")!.scrollTop).toBe(0);
  });

  it("are not offered while the list is read", async () => {
    await gear("elevenlabs", ELEVENLABS);
    await speaksWith(OPENAI, () => new Promise(() => {}));
    expect(document.querySelector('[role="status"]')!.textContent).toContain("Loading voices");
    expect(radios()).toEqual([]);
  });
});

describe("hearing a voice before it is picked", () => {
  const SAID: VoicesInUse = { ...OPENAI, voices: [...OPENAI.voices.map((voice): Voice => ({ ...voice, canSaySample: true })), { id: "gleam", name: "Gleam" }] };
  let presses: Array<{ voice: string; signal: AbortSignal; answer(response: Response): void }>;
  let played: HTMLAudioElement[];

  beforeEach(() => {
    presses = [];
    played = [];
    const others = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
      if (String(input) !== "/api/voice/samples") return others(input, init);
      return new Promise((answer, refuse) => {
        init!.signal!.addEventListener("abort", () => refuse(init!.signal!.reason));
        presses.push({ voice: JSON.parse(String(init!.body)).voice, signal: init!.signal!, answer });
      });
    }));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLAudioElement) { played.push(this); });
  });

  const hear = (name: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="Hear ${name}"]`);
  const stateOf = (button: HTMLElement | null) => button?.getAttribute("aria-busy") === "true" ? "waiting" : button?.getAttribute("aria-pressed") === "true" ? "playing" : "still";
  const sound = () => new Response(new Blob(["RIFF"], { type: "audio/wav" }));
  const answerLast = async (response: Response) => { await act(async () => presses.at(-1)!.answer(response)); await settle(); };
  const hearIt = () => document.querySelector<HTMLElement>("[data-voice-hear]");

  it("asks nothing until a press, waits, plays, and stops on the next press", async () => {
    await show(SAID);
    await press(opener()!);
    expect(presses).toEqual([]);
    expect(hear("Gleam")).toBeNull();
    await press(hear("Cedar")!);
    await press(hear("Cedar")!);
    expect(presses.map(({ voice }) => voice)).toEqual(["cedar"]);
    expect(stateOf(hear("Cedar"))).toBe("waiting");
    await answerLast(sound());
    expect([stateOf(hear("Cedar")), played.length]).toEqual(["playing", 1]);
    await press(hear("Cedar")!);
    expect(stateOf(hear("Cedar"))).toBe("still");
    expect(checked()).toEqual(["Marin"]);
  });

  it("stops waiting for one voice when another is pressed, and for that one when the list closes", async () => {
    await show(SAID);
    await press(opener()!);
    await press(hear("Marin")!);
    await press(hear("Cedar")!);
    expect(presses.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    expect([stateOf(hear("Marin")), stateOf(hear("Cedar"))]).toEqual(["still", "waiting"]);
    await press(opener()!);
    expect(presses[1]!.signal.aborted).toBe(true);
    expect(played).toEqual([]);
  });

  it("says on the voice's own line that it did not play, and plays on the next press", async () => {
    await show(SAID);
    await press(opener()!);
    await press(hear("Cedar")!);
    await answerLast(Response.json({ error: "no" }, { status: 502 }));
    expect(radios().map(({ textContent }) => textContent)).toEqual(["Marin", "CedarDidn't play", "Gleam"]);
    await press(hear("Cedar")!);
    expect(radios()[1]!.textContent).toBe("Cedar");
    await answerLast(sound());
    expect(stateOf(hear("Cedar"))).toBe("playing");
  });

  it.each([
    { where: "on this computer", device: undefined, without: "A voice on this computer.", withFiles: "A voice on this computer." },
    { where: "on another computer", device: { id: "workshop", name: "Workshop PC" }, without: "A voice on Workshop PC.", withFiles: "A voice on Workshop PC. Press play to hear it." },
  ])("of a bot $where asks that computer for the voice, names it, and offers the voice once its files are there", async ({ device, without, withFiles }) => {
    bot.device = device;
    const others = globalThis.fetch;
    let filesAreThere = false;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
      if (String(input) === "/api/threads/thread-ada/call-voice") return Promise.resolve(Response.json({ device: "Studio PC", phase: filesAreThere ? "ready" : "downloading", received: 0, bytes: 1, ...(filesAreThere ? { canSaySamples: true } : {}) }));
      return others(String(input) === "/api/threads/thread-ada/voice-sample" ? "/api/voice/samples" : input, init);
    }));
    await show({ list: "kokoro", speeds: NORMAL_ONLY, voices: voices("Heart", "Bella"), usual: "heart" });
    expect(text()).toContain(without);
    expect([hearIt(), text().includes("Press play")]).toEqual([null, false]);
    filesAreThere = true;
    await vi.waitFor(() => expect(hearIt()).not.toBeNull(), { timeout: 5_000 });
    expect(text()).toContain(withFiles);
    await press(opener()!);
    await press(hear("Bella")!);
    expect(presses.map(({ voice }) => voice)).toEqual(["bella"]);
    await answerLast(sound());
    expect(stateOf(hear("Bella"))).toBe("playing");
  });

  it("does the same for Hear it, with the sentence under Voice", async () => {
    await show(SAID);
    expect(text()).toContain("One of OpenAI's voices. Press play to hear it.");
    await press(hearIt()!);
    expect([stateOf(hearIt()), presses[0]!.voice]).toEqual(["waiting", "marin"]);
    await answerLast(Response.json({ error: "no" }, { status: 502 }));
    expect(text()).toContain("Didn't play. Try again.");
    expect(text()).not.toContain("One of OpenAI's voices. Press play to hear it.");
    for (const [code, says] of [["own-voice-away", "Turn on the computer this voice was made on to hear it."], ["own-voice-gone", "This voice was deleted"]]) {
      await press(hearIt()!);
      await answerLast(Response.json({ error: "no", code }, { status: 409 }));
      expect(text()).toContain(says);
    }
  });
});
