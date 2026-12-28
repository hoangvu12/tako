// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ChangedPreset, ModelLine, OfferedModel, PresetParts, VoiceParts, VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { LocalModelState, VoiceServiceStatus, VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import { setLocale } from "@/lib/i18n";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore } from "@/state/store";
import { SubPageContext } from "@/components/molecules/sub-page";
import { voiceSubPage } from "../choose/VoicePages";
import type { MixOnTheWire } from "./HearsRow";
import { ListedPartRow } from "./ListedPartRow";
import { downloadWhatItMisses, rememberItWasRemoved } from "./part-list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

type Mix = Exclude<PresetParts, { live: unknown }>;
const MB = 1_000_000;
const PRESET = "daily-calls";
const model = (id: string, name: string): OfferedModel => ({ id, name });
const onComputer = (id: string, name: string, bytes: number, phase: "missing" | "ready", line: ModelLine = "englishOnly"): OfferedModel => ({ id, name, languages: ["en"], line, onComputer: { downloadedAs: id, bytes, state: { phase } } });

const MOONSHINE = onComputer("moonshine", "Moonshine", 120 * MB, "ready"), KOKORO = onComputer("kokoro", "Kokoro", 65 * MB, "ready");
const SCRIBE = model("scribe_v2_realtime", "Scribe v2 Realtime"), NOVA = model("nova-3", "Nova-3"), MEDICAL = model("nova-3-medical", "Nova-3 Medical"), WHISPER = model("whisper-large-v3", "Whisper Large v3");
const TURBO = model("eleven_v4_turbo", "Eleven v4 Turbo"), ELEVEN_V4 = model("eleven_v4", "Eleven v4"), FLUX = model("flux", "Flux");
const SERVER_NAMES_ITS_OWN_CALLS_HEARING = "Scribe v3 Live";
const VOICES_ITS_OWN_CALL_SPEAKS_WITH = [undefined, TURBO.id];
const OFFERS: VoiceParts = {
  thinks: [],
  hears: [
    { from: "local", hasKey: true, rest: "listed", recommended: MOONSHINE, models: [MOONSHINE, onComputer("parakeet", "Parakeet", 670 * MB, "missing", "smallManyLanguages")] },
    { from: "deepgram", hasKey: true, rest: "ask", recommended: NOVA, models: [NOVA] },
    { from: "elevenlabs", hasKey: false, rest: "listed", recommended: SCRIBE, models: [SCRIBE] },
    { from: "groq", hasKey: false, rest: "listed", recommended: WHISPER, models: [WHISPER, model("whisper-large-v3-turbo", "Whisper Large v3 Turbo")] },
    { from: "own-server", hasKey: false, rest: "listed", recommended: model("whisper-1", "whisper-1"), models: [model("whisper-1", "whisper-1")] },
  ],
  speaks: [
    { from: "local", hasKey: true, rest: "listed", recommended: KOKORO, models: [KOKORO] },
    { from: "elevenlabs", hasKey: false, rest: "listed", recommended: TURBO, models: [TURBO, ELEVEN_V4] },
    { from: "deepgram", hasKey: true, rest: "listed", recommended: FLUX, models: [FLUX] },
  ],
};
const WHOLLY_ELEVENLABS: Mix = { hears: { from: "elevenlabs" }, thinks: { by: "service", service: "elevenlabs" }, speaks: { from: "elevenlabs" } };

interface Home {
  saved: Mix;
  everyDeepgramModel: OfferedModel[];
  deepgramCannotBeRead: boolean;
  refusesWith: string | null;
  settingsCannotBeRead: boolean;
  parakeetHere: { bytesLeft: number; state: LocalModelState; programLeft?: number };
  takesTheCalls: boolean;
  askedOfThisComputer: string[];
  itsOwnCallHearsWith: { id: string; name: string };
  savesSent: Array<Partial<Mix>>;
  holdTheNextSave: boolean;
  letTheHeldSaveThrough(): void;
}
let home: Home;
let root: Root;

const VOICE: VoiceSettings = { callService: null, speaks: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null };
const service = (id: VoiceServiceStatus["id"], configured: boolean): VoiceServiceStatus =>
  ({ id, calls: id !== "groq", dictation: true, configured, models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });

const everyModel = (): OfferedModel[] => [...OFFERS.hears, ...OFFERS.speaks].flatMap((offer) => [offer.recommended, ...offer.models]).concat(home.everyDeepgramModel);
const runsInItsOwnCall = ({ hears, thinks, speaks }: Mix): boolean =>
  thinks.by === "service" && hears.from === thinks.service && speaks.from === thinks.service && !hears.model && VOICES_ITS_OWN_CALL_SPEAKS_WITH.includes(speaks.model);

function asTheServerTellsIt(): WirePreset {
  const { hears, thinks, speaks } = home.saved, inItsOwnCall = runsInItsOwnCall(home.saved);
  const named = (part: "hears" | "speaks", { from, model: picked }: Mix["hears"] | Mix["speaks"]) =>
    everyModel().find(({ id }) => id === (picked ?? OFFERS[part].find((offer) => offer.from === from)!.recommended.id))?.name;
  return {
    id: PRESET, name: "Daily calls", parts: home.saved, runs: inItsOwnCall ? "on-the-service" : "in-tako",
    models: { hears: inItsOwnCall ? home.itsOwnCallHearsWith.name : named("hears", hears), thinks: thinks.by === "service" ? "GLM 5.2" : "Claude Haiku 5.5", speaks: named("speaks", speaks) },
    ...(inItsOwnCall ? { thinksStaysWith: { hears: [home.itsOwnCallHearsWith.id], speaks: [TURBO.id] } } : {}),
    needs: [hears.from, speaks.from].flatMap((from) => (from === "elevenlabs" || from === "groq" || from === "own-server" ? [{ kind: "key" as const, service: from }] : [])),
  };
}

async function answer(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  if (path === "/api/voice/presets") return Response.json({ inUse: home.takesTheCalls ? PRESET : null, dictation: { offers: [], now: null }, builtIn: [], own: [asTheServerTellsIt()] } satisfies VoicePresets);
  if (path === "/api/voice/parts") return Response.json(OFFERS);
  if (path === `/api/voice/presets/${PRESET}` && method === "PATCH") {
    const { parts: changed } = JSON.parse(String(init!.body)) as { parts: Partial<Mix> };
    home.savesSent.push(changed);
    if (home.holdTheNextSave) {
      home.holdTheNextSave = false;
      await new Promise<void>((through) => { home.letTheHeldSaveThrough = through; });
    }
    if (home.refusesWith) return Response.json({ error: home.refusesWith }, { status: 409 });
    const before = home.saved.thinks, asSent: Mix = { ...home.saved, ...changed };
    const thinkingLeaves = !changed.thinks && before.by === "service" && !runsInItsOwnCall(asSent);
    home.saved = thinkingLeaves ? { ...asSent, thinks: { by: "tako" } } : asSent;
    return Response.json({ ...asTheServerTellsIt(), ...(thinkingLeaves ? { thinksWas: { service: before.service, name: "GLM 5.2" } } : {}) } satisfies ChangedPreset);
  }
  if (path === "/api/voice/services/deepgram/models/hearing") {
    return Response.json(home.deepgramCannotBeRead
      ? { models: [NOVA], recommended: NOVA.id, picked: null, inUse: NOVA.id, trouble: "network" }
      : { models: home.everyDeepgramModel, recommended: NOVA.id, picked: null, inUse: NOVA.id });
  }
  if (path === "/api/voice/services") return Response.json({ services: [service("deepgram", true), service("elevenlabs", false), service("groq", false)] });
  const onThisComputer = () => ({ available: true, size: 185 * MB, model: { phase: "ready" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: 0 }, models: [{ id: "parakeet", pickedAs: "parakeet", bytes: 670 * MB, bytesLeft: home.parakeetHere.bytesLeft, state: home.parakeetHere.state, runsOn: [{ path: "program", bytes: 12 * MB, bytesLeft: home.parakeetHere.programLeft ?? 0 }] }] });
  if (path === "/api/voice/local") return Response.json(onThisComputer());
  if (path === "/api/voice/local/prepare" || path === "/api/voice/local/cancel") {
    const asked = path.endsWith("prepare") ? "download" : "cancel";
    home.askedOfThisComputer.push(`${asked} ${(JSON.parse(String(init!.body)) as { model: string }).model}`);
    home.parakeetHere = asked === "download" ? { bytesLeft: 458 * MB, state: { phase: "downloading", received: 212 * MB } } : { bytesLeft: 670 * MB, state: { phase: "missing" } };
    return Response.json(onThisComputer());
  }
  if (path === "/api/config") return home.settingsCannotBeRead ? Response.json({ error: "down" }, { status: 500 }) : Response.json({ voice: { ...VOICE } });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Shown() {
  const { state, dispatch } = useStore();
  const [at, setAt] = useState<string | undefined>(`voice-service:${PRESET}`);
  useEffect(() => { dispatch({ type: "configStatus", config: { voice: VOICE } as ConfigStatus }); }, [dispatch]);
  if (!state.config) return null;
  return createElement(SubPageContext.Provider, { value: { at, open: (id: string) => setAt(id), back: () => setAt(undefined) } }, voiceSubPage(at));
}

async function openThePreset(saved: Mix = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } }): Promise<void> {
  home.saved = saved;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Shown))));
  await settle();
}

type Part = "hears" | "thinks" | "speaks";
const partRow = (part: Part) => document.querySelector<HTMLElement>(`[data-voice-part="${part}"]`)!;
const pill = (part: "hears" | "speaks" = "hears") => partRow(part).querySelector<HTMLButtonElement>("[data-voice-part-list]")!;
const list = () => document.querySelector<HTMLElement>("[role='tree']:not([data-closed])");
const rows = () => [...(list()?.querySelectorAll<HTMLElement>("[role='treeitem']") ?? [])];
const row = (startsWith: string) => rows().find((one) => one.textContent!.startsWith(startsWith))!;
const said = () => rows().map((one) => one.textContent);
const ticked = () => rows().filter((one) => one.getAttribute("aria-selected") === "true").map((one) => one.textContent);
const highlighted = () => document.activeElement!.textContent;
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const key = async (name: string, on: Element = document.activeElement!) => { await act(async () => { on.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); }); await settle(); };

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  home = {
    saved: WHOLLY_ELEVENLABS, everyDeepgramModel: [NOVA, MEDICAL, model("nova-2-general", "Nova-2 General")], deepgramCannotBeRead: false,
    refusesWith: null, settingsCannotBeRead: false, parakeetHere: { bytesLeft: 670 * MB, state: { phase: "missing" } }, takesTheCalls: false, askedOfThisComputer: [], itsOwnCallHearsWith: { id: "scribe_v3_live", name: SERVER_NAMES_ITS_OWN_CALLS_HEARING }, savesSent: [], holdTheNextSave: false, letTheHeldSaveThrough: () => {},
  };
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe("the list of what hears or speaks, on a preset of the person's own", () => {
  it("hands a pick to the page that asked for it, and saves nothing itself", async () => {
    home.saved = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } };
    const picks: unknown[] = [];
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await act(async () => root.render(createElement(StoreProvider, null,
      createElement(ListedPartRow, { part: "hears", preset: asTheServerTellsIt() as MixOnTheWire, offers: OFFERS.hears, onPick: (pick) => { picks.push(pick); } }))));
    await settle();
    await press(pill());
    await press(row("ElevenLabs"));
    expect(picks).toEqual([{ from: "elevenlabs", model: SCRIBE.id }]);
    expect(home.savesSent).toEqual([]);
    expect(pill().textContent).toBe("Moonshine");
  });

  it("opens to the models on the computer, then the services, each with its size or its key, and ticks the one saved", async () => {
    await openThePreset();
    expect(pill().getAttribute("aria-label")).toBe("Hears: Moonshine");
    expect(list()).toBeNull();
    await press(pill());
    expect(said()).toEqual([
      "MoonshineEnglish only120 MBDownloaded", "ParakeetSmall, many languages670 MBDownload",
      "DeepgramNova-3Key added", "ElevenLabsScribe v2 RealtimeAdd key", "GroqWhisper Large v3Add key", "Your own serverwhisper-1",
    ]);
    expect([...list()!.querySelectorAll("[role='group']")].map((group) => document.getElementById(group.getAttribute("aria-labelledby")!)!.textContent)).toEqual(["On this computer", "Services"]);
    expect(ticked()).toEqual(["MoonshineEnglish only120 MBDownloaded"]);
  });

  it("saves a picked service at once, shows it on the row with what it still needs, and ticks it the next time", async () => {
    await openThePreset();
    await press(pill());
    await press(row("ElevenLabs"));
    expect(home.saved.hears).toEqual({ from: "elevenlabs", model: SCRIBE.id });
    expect(list()).toBeNull();
    expect(pill().textContent).toBe("Scribe v2 Realtime");
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("ElevenLabs needs a key before it can hear.");
    await press(pill());
    expect(ticked()).toEqual(["ElevenLabsScribe v2 RealtimeAdd key"]);
  });

  it("opens a service in place to its models, saves another model with its name, and sends nothing for the one already saved", async () => {
    await openThePreset();
    await press(pill());
    await press(row("Groq"));
    expect(home.savesSent).toEqual([]);
    expect(row("Groq").getAttribute("aria-expanded")).toBe("true");
    expect(said().slice(4, 7)).toEqual(["GroqWhisper Large v3Add key", "Whisper Large v3Recommended", "Whisper Large v3 Turbo"]);
    await press(row("Whisper Large v3 Turbo"));
    expect(home.savesSent).toEqual([{ hears: { from: "groq", model: "whisper-large-v3-turbo" } }]);
    await press(pill());
    expect(ticked()).toEqual(["GroqWhisper Large v3 TurboAdd key"]);
    await press(row("Groq"));
    expect(highlighted()).toBe("Whisper Large v3 Turbo");
    await press(row("Whisper Large v3 Turbo"));
    expect(home.savesSent.length).toBe(1);
    await press(pill());
    await press(row("Groq"));
    await press(row("Whisper Large v3Recommended"));
    expect(home.saved.hears).toEqual({ from: "groq", model: WHISPER.id });
  });

  it("says so when a service's models cannot be read, keeps the saved model ticked, and saves nothing when the service is pressed again to close it", async () => {
    home.deepgramCannotBeRead = true;
    await openThePreset({ hears: { from: "deepgram", model: MEDICAL.id }, thinks: { by: "tako" }, speaks: { from: "local" } });
    await press(pill());
    expect(ticked()).toEqual(["DeepgramNova-3 MedicalKey added"]);
    await press(row("Deepgram"));
    expect(said().slice(2, 6)).toEqual(["DeepgramNova-3 MedicalKey added", "Nova-3Recommended", "Nova-3 Medical", "Couldn't load the model list. Calls keep this model.Try again"]);
    expect(ticked()).toEqual(["Nova-3 Medical"]);
    await press(row("Deepgram"));
    expect(list()).not.toBeNull();
    expect(row("Deepgram").getAttribute("aria-expanded")).toBe("false");
    expect(home.savesSent).toEqual([]);
    expect(home.saved.hears).toEqual({ from: "deepgram", model: MEDICAL.id });
    await press(row("Deepgram"));
    home.deepgramCannotBeRead = false;
    await press(row("Couldn't load"));
    expect(said().slice(2, 6)).toEqual(["DeepgramNova-3 MedicalKey added", "Nova-3Recommended", "Nova-3 Medical", "Nova-2 General"]);
  });

  it("keeps both of two quick picks in different rows", async () => {
    await openThePreset();
    home.holdTheNextSave = true;
    await press(pill("hears"));
    await press(row("ElevenLabs"));
    await press(pill("speaks"));
    await press(row("Deepgram"));
    await act(async () => home.letTheHeldSaveThrough());
    await settle();
    expect(home.saved).toEqual({ hears: { from: "elevenlabs", model: SCRIBE.id }, thinks: { by: "tako" }, speaks: { from: "deepgram", model: FLUX.id } });
    expect([pill("hears").textContent, pill("speaks").textContent]).toEqual(["Scribe v2 Realtime", "Flux"]);
  });

  it("keeps the last of two quick picks in the same row", async () => {
    await openThePreset();
    home.holdTheNextSave = true;
    await press(pill());
    await press(row("ElevenLabs"));
    await press(pill());
    await press(row("Parakeet"));
    await act(async () => home.letTheHeldSaveThrough());
    await settle();
    expect(home.saved.hears).toEqual({ from: "local", model: "parakeet" });
    expect(pill().textContent).toBe("Parakeet");
  });

  it("takes a model the service's own call cannot run, and thinking moves to the person's own model", async () => {
    await openThePreset(WHOLLY_ELEVENLABS);
    expect(partRow("thinks").textContent).toContain("GLM 5.2");
    await press(pill("speaks"));
    await press(row("ElevenLabs"));
    await press(rows().find((one) => one.textContent === "Eleven v4")!);
    expect(home.saved).toEqual({ hears: { from: "elevenlabs" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs", model: ELEVEN_V4.id } });
    expect(partRow("speaks").querySelector("[role='alert']")!.textContent).toBe("ElevenLabs needs a key before it can speak.");
    expect(partRow("thinks").textContent).toContain("Claude Haiku 5.5");
  });

  it("ticks no listed model for the hearing a service's own call uses, and names it on the service's row", async () => {
    await openThePreset(WHOLLY_ELEVENLABS);
    await press(pill());
    expect(ticked()).toEqual([`ElevenLabs${SERVER_NAMES_ITS_OWN_CALLS_HEARING}Add key`]);
  });

  it("ticks the model the server says a service's own call hears with, even where the shown name fits another model", async () => {
    home.itsOwnCallHearsWith = { id: MEDICAL.id, name: NOVA.name };
    await openThePreset({ hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } });
    await press(pill());
    await press(row("Deepgram"));
    expect(ticked()).toEqual(["Nova-3 Medical"]);
  });

  it("keeps the tick on the open service while none of its listed models is the one that hears", async () => {
    home.itsOwnCallHearsWith = FLUX;
    await openThePreset({ hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } });
    await press(pill());
    await press(row("Deepgram"));
    expect(said()).toContain("Nova-3 Medical");
    expect(ticked()).toEqual(["DeepgramFluxKey added"]);
  });

  it("shows thinking with the person's own model at once when a part leaves the service whose model was thinking", async () => {
    await openThePreset(WHOLLY_ELEVENLABS);
    await press(pill());
    await press(row("Moonshine"));
    expect(home.saved).toEqual({ hears: { from: "local", model: MOONSHINE.id }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } });
    expect(partRow("thinks").textContent).toContain("Claude Haiku 5.5");
    expect(partRow("thinks").querySelector("button[aria-haspopup]")?.textContent).toBe("Claude Haiku 5.5");
  });

  it("works by keyboard alone: arrows move, right opens a service, left goes back to it and closes it, Enter picks, Escape leaves without a pick", async () => {
    await openThePreset();
    await key("ArrowDown", pill());
    expect(highlighted()).toBe("MoonshineEnglish only120 MBDownloaded");
    await key("End");
    await key("ArrowUp");
    expect(highlighted()).toBe("GroqWhisper Large v3Add key");
    await key("ArrowRight");
    await key("ArrowDown");
    await key("ArrowDown");
    expect(highlighted()).toBe("Whisper Large v3 Turbo");
    await key("ArrowLeft");
    expect(highlighted()).toBe("GroqWhisper Large v3Add key");
    await key("ArrowLeft");
    expect(row("Groq").getAttribute("aria-expanded")).toBe("false");
    await key("Escape");
    expect(list()).toBeNull();
    expect(home.savesSent).toEqual([]);
    expect(document.activeElement).toBe(pill());
    await key("ArrowDown", pill());
    await key("ArrowDown");
    await key("Enter");
    expect(home.saved.hears).toEqual({ from: "local", model: "parakeet" });
    expect(document.activeElement).toBe(pill());
  });

  it("lists every one of 60 models in one service and lands on the saved one when the service opens", async () => {
    home.everyDeepgramModel = Array.from({ length: 60 }, (_, at) => (at === 0 ? NOVA : model(`voice-model-${at + 1}`, `Voice model ${at + 1}`)));
    await openThePreset();
    await press(pill());
    await press(row("Deepgram"));
    expect(rows().length).toBe(OFFERS.hears.length + 1 + 60);
    await press(row("Voice model 50"));
    expect(home.saved.hears).toEqual({ from: "deepgram", model: "voice-model-50" });
    await press(pill());
    await press(row("Deepgram"));
    expect(highlighted()).toBe("Voice model 50");
    expect(ticked()).toEqual(["Voice model 50"]);
  });

  it("leaves the row showing what is saved and gives the whole reason when the server refuses a pick", async () => {
    home.refusesWith = "Your own ElevenLabs agent decides the models of its calls. Use a preset that picks none, or change them in the agent.";
    await openThePreset();
    await press(pill());
    await press(row("ElevenLabs"));
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe(home.refusesWith);
    expect(pill().textContent).toBe("Moonshine");
    expect(home.saved.hears).toEqual({ from: "local" });
  });

  it("shows a saved pick as saved even when the settings cannot be read afterwards", async () => {
    await openThePreset();
    home.settingsCannotBeRead = true;
    await press(pill());
    await press(row("Parakeet"));
    expect(pill().textContent).toBe("Parakeet");
  });

  it("downloads a model on this computer when it is picked, shows how far it is on the row, and stops and deletes it on Cancel", async () => {
    home.takesTheCalls = true;
    await openThePreset();
    await press(pill());
    await press(row("Parakeet"));
    expect(home.askedOfThisComputer).toEqual(["download parakeet"]);
    expect(partRow("hears").textContent).toContain("Downloading, 212 of 670 MB");
    expect(partRow("hears").querySelector("[role='progressbar']")!.getAttribute("aria-valuenow")).toBe("32");
    await press(pill());
    expect(row("Parakeet").textContent).toBe("ParakeetSmall, many languages212 of 670 MB");
    await key("Escape");

    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Cancel")!);
    expect(home.askedOfThisComputer).toEqual(["download parakeet", "cancel parakeet"]);
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("Not downloaded, 670 MB.");
    expect(partRow("hears").querySelector("[role='progressbar']")).toBeNull();

    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Download")!);
    expect(home.askedOfThisComputer).toEqual(["download parakeet", "cancel parakeet", "download parakeet"]);
    expect(partRow("hears").textContent).toContain("Downloading, 212 of 670 MB");
  });

  it("says nothing of a download in a model's row once its own files are all here and only what it runs on is arriving", async () => {
    home.parakeetHere = { bytesLeft: 0, state: { phase: "downloading", received: 670 * MB }, programLeft: 9 * MB };
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").textContent).not.toContain("Downloading");
    expect(partRow("hears").querySelector("[role='progressbar']")).toBeNull();
    expect([...partRow("hears").querySelectorAll("button")].map((one) => one.textContent)).not.toContain("Cancel");
  });

  it("says a download that stopped without a fault in plain words, with no warning, and offers to carry on", async () => {
    home.parakeetHere = { bytesLeft: 458 * MB, state: { phase: "unfinished", received: 212 * MB } };
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").textContent).toContain("The download stopped at 212 of 670 MB.");
    expect(partRow("hears").querySelector("[role='alert']")).toBeNull();
    expect([...partRow("hears").querySelectorAll("button")].map((one) => one.textContent)).toContain("Resume");
  });

  it("offers Try again, not Resume, when a failed download kept nothing", async () => {
    home.parakeetHere = { bytesLeft: 670 * MB, state: { phase: "failed", received: 0, offline: false } };
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    const offered = [...partRow("hears").querySelectorAll("button")].map((one) => one.textContent);
    expect(offered).toContain("Try again");
    expect(offered).not.toContain("Resume");
  });

  it.each([
    ["Try again", { phase: "failed", received: 212 * MB, offline: false }],
    ["Resume", { phase: "unfinished", received: 212 * MB }],
    ["Download", { phase: "missing" }],
  ] satisfies Array<[string, LocalModelState]>)("offers %s in the list for a model whose download is %o", async (offered, state) => {
    home.parakeetHere = { bytesLeft: 458 * MB, state };
    await openThePreset();
    await press(pill());
    expect(row("Parakeet").textContent!.endsWith(offered)).toBe(true);
  });

  it("keeps a preset nobody uses calm: a model that was never downloaded shows its size beside the list, with no warning and no Download", async () => {
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").textContent).toBe("HearsTurns what you say into text.670 MBParakeet");
    expect(partRow("hears").querySelector("[role='alert']")).toBeNull();
    expect([...partRow("hears").querySelectorAll("button")].map((one) => one.textContent)).not.toContain("Download");
  });

  it("says the person removed the model in a preset nobody uses too, with Download", async () => {
    rememberItWasRemoved("parakeet");
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("You removed Parakeet.");
    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Download")!);
    expect(home.askedOfThisComputer).toEqual(["download parakeet"]);
  });

  it("shows a missing model in the phone app with no button that downloads it", async () => {
    document.documentElement.dataset.mobileApp = "1";
    home.takesTheCalls = true;
    try {
      await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
      expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("Not downloaded, 670 MB.");
      expect([...partRow("hears").querySelectorAll("button")].map((one) => one.textContent)).not.toContain("Download");
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("shows a failed download in the phone app with no button that carries it on", async () => {
    document.documentElement.dataset.mobileApp = "1";
    home.parakeetHere = { bytesLeft: 458 * MB, state: { phase: "failed", received: 212 * MB, offline: false } };
    try {
      await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
      expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("Download failed at 212 of 670 MB.");
      expect([...partRow("hears").querySelectorAll("button")].map((one) => one.textContent)).not.toContain("Resume");
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("downloads the models a preset misses and not the program they bring with them", async () => {
    await downloadWhatItMisses({ needs: [{ kind: "key", service: "groq" }, { kind: "download", model: "parakeet", bytes: 670 * MB, downloads: ["parakeet"] }, { kind: "download", model: "program", bytes: 12 * MB, downloads: ["parakeet"] }] });
    expect(home.askedOfThisComputer).toEqual(["download parakeet"]);
  });

  it("downloads the program alone when the preset's models are here and only the program is missing", async () => {
    home.parakeetHere = { bytesLeft: 0, state: { phase: "unfinished", received: 670 * MB }, programLeft: 12 * MB };
    await downloadWhatItMisses({ needs: [{ kind: "download", model: "program", bytes: 12 * MB, downloads: ["parakeet"] }] });
    expect(home.askedOfThisComputer).toEqual(["download parakeet"]);
  });

  it("says the person removed the model, until they download it again", async () => {
    rememberItWasRemoved("parakeet");
    home.takesTheCalls = true;
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("You removed Parakeet.");
    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Download")!);
    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Cancel")!);
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("Not downloaded, 670 MB.");
  });

  it("says where a download failed and offers to carry on from there", async () => {
    home.parakeetHere = { bytesLeft: 458 * MB, state: { phase: "failed", received: 212 * MB, offline: false } };
    await openThePreset({ hears: { from: "local", model: "parakeet" }, thinks: { by: "tako" }, speaks: { from: "local" } });
    expect(partRow("hears").querySelector("[role='alert']")!.textContent).toBe("Download failed at 212 of 670 MB.");
    await press([...partRow("hears").querySelectorAll("button")].find((one) => one.textContent === "Resume")!);
    expect(home.askedOfThisComputer).toEqual(["download parakeet"]);
  });

  it("asks for the address of a person's own server, not for a key", async () => {
    await openThePreset();
    await press(pill());
    await press(row("Your own server"));
    expect(home.saved.hears).toEqual({ from: "own-server", model: "whisper-1" });
    const buttons = [...partRow("hears").querySelectorAll("button")].map((button) => button.textContent);
    expect(buttons).toEqual(["Address", "whisper-1"]);
  });
});
