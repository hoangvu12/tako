// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { NoThinking, PresetNeed, VoiceParts, VoicePresets, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import type { KeyVerdict, VoiceServiceStatus, VoiceSettings } from "../../../../../../../packages/shared/voice-services";
import type { CardSealKey } from "../../../../../../../packages/shared/saved-secrets";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import type { ConfigStatus } from "@/state/config-status";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore } from "@/state/store";
import { SubPageContext } from "@/components/molecules/ListRows";
import { VoiceHome, voiceSubPage } from "@/components/organisms/voice/choose/VoicePages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const SERVER_SEALER: string = "../../../../../../server/card-seal.ts";
const { createCardSealer } = await import(/* @vite-ignore */ SERVER_SEALER) as { createCardSealer(): { publicKey(): CardSealKey } };
const sealer = createCardSealer();
const MB = 1_000_000;

interface Home {
  voice: VoiceSettings;
  services: VoiceServiceStatus[];
  presets: VoicePresets;
  canRunOnThisComputer: boolean;
  downloading: boolean;
  downloaded: boolean;
  programStillToCome?: { left: number; arriving: boolean; failed?: true };
  programFiles?: Record<string, { path: string; bytes: number; bytesLeft: number }[]>;
  askedOfThisComputer: string[];
  thinking?: NoThinking;
  refusesToUse?: string;
  refusesToDelete?: boolean;
  changeSent?: unknown;
  keyVerdict?: Promise<KeyVerdict>;
  presetsWaitFor?: Promise<void>;
}

let home: Home;
let root: Root;
let tellThePage: (config: ConfigStatus) => void;

const service = (id: VoiceServiceStatus["id"], configured: boolean, dictation = false): VoiceServiceStatus =>
  ({ id, calls: true, dictation, configured, ...(configured ? { last4: "9f2c" } : {}), models: [], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });

const keyNeeds = (id: "gemini" | "deepgram" | "elevenlabs") => (home.services.find((one) => one.id === id)!.configured ? [] : [{ kind: "key" as const, service: id }]);

function presetsNow(): VoicePresets {
  const gemini: WirePreset = { id: "gemini", parts: { live: "gemini" }, runs: "on-the-service", models: { live: "Gemini Live 1" }, needs: keyNeeds("gemini") };
  const deepgram: WirePreset = {
    id: "deepgram", parts: { hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram" }, speaks: { from: "deepgram" } },
    runs: "on-the-service", models: { hears: "Flux", thinks: "Claude Haiku 5.5", speaks: "Aura-2" }, needs: keyNeeds("deepgram"),
  };
  const computer: WirePreset = {
    id: "computer", parts: { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } },
    runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Sonnet 5", speaks: "Kokoro" },
    needs: home.canRunOnThisComputer ? DOWNLOADS : DOWNLOADS.map(({ model }) => ({ kind: "cannot-run", model })),
  };
  const needsOf = ({ parts }: WirePreset): PresetNeed[] => ("live" in parts ? keyNeeds(parts.live as "gemini") : [parts.hears.from, parts.speaks.from].flatMap((from, at): PresetNeed[] => (from === "deepgram" || from === "elevenlabs" ? keyNeeds(from) : home.downloaded ? [] : [DOWNLOADS[at]!])).concat(home.programStillToCome ? [{ kind: "download", model: "program", bytes: 12 * MB, downloads: ["moonshine"] }] : []).concat(home.thinking ? [{ kind: "engine", why: home.thinking }] : []));
  return { ...home.presets, builtIn: [gemini, deepgram, computer], own: home.presets.own.map((own) => ({ ...own, needs: needsOf(own) })) };
}

const DOWNLOADS = [{ kind: "download", model: "moonshine", bytes: 120 * MB, downloads: ["moonshine"] }, { kind: "download", model: "kokoro", bytes: 65 * MB, downloads: ["kokoro"] }] as const;

function offersNow(): VoiceParts {
  const state = home.downloaded ? { phase: "ready" as const } : home.downloading ? { phase: "downloading" as const, received: 0 } : { phase: "missing" as const };
  return {
    thinks: [],
    hears: [{ from: "local", hasKey: true, rest: "listed", recommended: { id: "moonshine", name: "Moonshine", onComputer: { downloadedAs: "moonshine", bytes: 120 * MB, state } }, models: [] }],
    speaks: [{ from: "local", hasKey: true, rest: "listed", recommended: { id: "kokoro", name: "Kokoro", onComputer: { downloadedAs: "kokoro", bytes: 65 * MB, state } }, models: [] }],
  };
}

const mix = (id: string, name: string, speaksFrom: "local" | "elevenlabs"): WirePreset => ({
  id, name, parts: { hears: { from: "local" }, thinks: { by: "tako", pick: { instanceId: "one", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: speaksFrom } },
  runs: "in-tako", models: { hears: "Moonshine", thinks: "Claude Haiku 5.5", speaks: speaksFrom === "local" ? "Kokoro" : "Eleven v4 Turbo" }, needs: [],
});

function freshHome(): Home {
  return {
    voice: { callService: null, speaks: null, dictationHears: null, dictationThrough: null, language: "auto", readTypedReplies: true, idleMinutes: 5, models: {}, pause: "normal", words: [], ownServerUrl: "", ownServerModel: "", elevenLabsAgent: null },
    services: [service("gemini", true), service("deepgram", false), service("elevenlabs", false)],
    presets: { inUse: null, dictation: { offers: [], now: null }, builtIn: [], own: [mix("daily-calls", "Daily calls", "local"), mix("with-elevenlabs", "Clear voice", "elevenlabs")] },
    canRunOnThisComputer: true,
    downloading: false,
    downloaded: false,
    askedOfThisComputer: [],
  };
}

function modelsOnThisComputer() {
  const program = home.programStillToCome;
  const listed = (id: string, name: string, part: "hear" | "speak", bytes: number, arriving: boolean) => ({
    id, pickedAs: id, name, part, languages: ["en"], bytes, bytesLeft: home.downloaded ? 0 : bytes,
    state: !home.downloaded ? home.downloading ? { phase: "downloading", received: 0 } : { phase: "missing" } : program?.failed && !arriving ? { phase: "failed", received: bytes, offline: false } : program ? { phase: arriving ? "downloading" : "unfinished", received: bytes } : { phase: "ready" }, runsOn: home.programFiles?.[id] ?? [{ path: "program", bytes: 12 * MB, bytesLeft: program?.left ?? 0 }],
  });
  return [listed("moonshine", "Moonshine", "hear", 120 * MB, program?.arriving ?? false), listed("kokoro", "Kokoro", "speak", 65 * MB, false)];
}

async function answer(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";
  const sent = () => JSON.parse(String(init!.body));
  if (path === "/api/seal-key") return Response.json({ sealKey: sealer.publicKey() });
  if (path === "/api/voice/presets") {
    await home.presetsWaitFor;
    return Response.json(presetsNow());
  }
  if (path === "/api/voice/parts") return Response.json(offersNow());
  if (path === "/api/voice/services") return Response.json({ services: home.services });
  if (path === "/api/voice/presets/in-use" && method === "PUT") {
    if (home.refusesToUse) return Response.json({ error: home.refusesToUse }, { status: 409 });
    home.presets = { ...home.presets, inUse: sent().id };
    return Response.json(presetsNow());
  }
  const own = /^\/api\/voice\/presets\/([\w-]+)$/.exec(path)?.[1];
  if (own && method === "PATCH") {
    home.changeSent = sent();
    home.presets = { ...home.presets, own: home.presets.own.map((one) => (one.id === own ? { ...one, name: sent().name } : one)) };
    return Response.json(home.presets.own.find((one) => one.id === own));
  }
  if (own && method === "DELETE" && home.refusesToDelete) return Response.json({ error: "Not now." }, { status: 500 });
  if (own && method === "DELETE") {
    home.presets = { ...home.presets, inUse: home.presets.inUse === own ? null : home.presets.inUse, own: home.presets.own.filter((one) => one.id !== own) };
    return Response.json(presetsNow());
  }
  const checked = /^\/api\/voice\/services\/([\w-]+)\/check$/.exec(path)?.[1];
  if (checked) return Response.json(await home.keyVerdict ?? { ok: true });
  if (path === "/api/config" && method === "PUT") {
    const keyOf = sent().sealedPaths as string[];
    const saved = keyOf.includes("tts.deepgramKey") ? "deepgram" : "elevenlabs";
    home.services = home.services.map((one) => (one.id === saved ? service(saved, true) : one));
    theKeyArrived();
    return Response.json({ voice: home.voice });
  }
  if (path === "/api/voice/local/prepare" || path === "/api/voice/local/cancel") {
    const starts = path.endsWith("prepare"), model = (sent() as { model?: string }).model;
    home.downloading = starts;
    if (model) home.askedOfThisComputer.push(`${starts ? "download" : "cancel"} ${model}`);
    if (home.programStillToCome) home.programStillToCome = starts ? { left: 9 * MB, arriving: true } : { left: 12 * MB, arriving: false };
    return Response.json({});
  }
  if (path === "/api/voice/local") return Response.json({ available: home.canRunOnThisComputer, size: 185 * MB, model: home.downloading ? { phase: "downloading", received: 74 * MB, total: 185 * MB } : { phase: "missing" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", models: modelsOnThisComputer(), program: { bytes: 0 } });
  if (path === "/api/config") return Response.json({ voice: home.voice });
  if (path === "/api/voice/settings" && method === "PATCH") {
    home.voice = { ...home.voice, ...sent() };
    return Response.json({ voice: home.voice });
  }
  if (path.startsWith("/api/voice/services/")) return Response.json({ models: [{ id: "gemini-live-1", name: "Gemini Live 1" }], recommended: "gemini-live-1", picked: null, inUse: "gemini-live-1" });
  if (path.startsWith("/api/boot") || path.startsWith("/api/bots") || path.startsWith("/api/events")) return new Promise<Response>(() => {});
  return Response.json({});
}

let theKeyArrived: () => void;
async function saveTheKey(): Promise<void> {
  const arrived = new Promise<void>((resolve) => { theKeyArrived = resolve; });
  await press(button("Save key")!);
  await act(async () => arrived);
  await settle();
}

const settle = () => act(async () => { for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });

function Shown({ first }: { first: string | undefined }) {
  const { state, dispatch } = useStore();
  const [at, setAt] = useState(first);
  useEffect(() => {
    tellThePage = (config) => { dispatch({ type: "configStatus", config }); publishLiveFrame({ kind: "config", ...config }); };
    tellThePage({ voice: home.voice } as ConfigStatus);
  }, [dispatch]);
  if (!state.config) return null;
  return createElement(SubPageContext.Provider, { value: { at, open: (id: string) => setAt(id), back: () => setAt(undefined) } }, at ? voiceSubPage(at) : createElement(VoiceHome, null, null));
}

async function open(preset: string): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Shown, { first: `voice-service:${preset}` }))));
  await settle();
}

const button = (label: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === label);
const press = async (target: Element) => { await act(async () => (target as HTMLElement).click()); await settle(); };
const theCall = () => document.querySelector('[data-settings-block="voice-use-calls"]')!;
const programLine = () => theCall().querySelector("[data-voice-program-line]");
const part = (name: "hears" | "thinks" | "speaks") => theCall().querySelector(`[data-voice-part="${name}"]`)!;
const underTheCall = () => theCall().querySelector("[data-settings-footnote]")?.textContent;
const dictation = () => document.querySelector('[data-settings-block="voice-live-dictation"]')!;
const pageTitle = () => document.querySelector("[data-voice-page] h3")?.textContent;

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
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => answer(String(input), init)));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const askedAfterTheEvent = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const savedElsewhere = async () => { await act(async () => tellThePage({ voice: { ...home.voice } } as ConfigStatus)); await askedAfterTheEvent(); await settle(); };
const keyField = (id: string) => document.querySelector<HTMLInputElement>(`[data-voice-key="${id}"] input`);

describe("a preset opened", () => {
  it("says calls wait for the download when the preset picked for calls lost its files, and offers Download in the row of each part, not in the head", async () => {
    home.presets = { ...home.presets, inUse: "daily-calls" };
    await open("daily-calls");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn use185 MB to downloadStop using");
    expect(underTheCall()).toBe("Calls can't start until Moonshine and Kokoro are downloaded.");
    expect(button("Stop using")).not.toBeUndefined();
    expect(part("hears").textContent).toBe("HearsNot downloaded, 120 MB.DownloadMoonshine");
    expect(part("speaks").textContent).toBe("SpeaksNot downloaded, 65 MB.DownloadKokoro");
    await press([...part("hears").querySelectorAll("button")].find((one) => one.textContent === "Download")!);
    expect(home.askedOfThisComputer).toEqual(["download moonshine"]);
    expect(home.downloading).toBe(true);
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn useStop using");
    expect(underTheCall()).toBe("Calls start when the download ends.");
  });

  it("gives the program the models run on its own line while only it is still to download, with Download, then progress and Cancel", async () => {
    home.downloaded = true;
    home.programStillToCome = { left: 12 * MB, arriving: false };
    home.presets = { ...home.presets, inUse: "daily-calls" };
    await open("daily-calls");
    expect(programLine()!.textContent).toBe("What the models run on12 MBDownload");
    expect(part("hears").textContent).toBe("HearsTurns what you say into text.Moonshine");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn use12 MB to downloadStop using");
    await press(programLine()!.querySelector("button")!);
    expect(home.askedOfThisComputer).toEqual(["download moonshine"]);
    expect(programLine()!.textContent).toBe("What the models run onDownloading, 3 of 12 MBCancel");
    expect(programLine()!.querySelector("[role='progressbar']")!.getAttribute("aria-valuenow")).toBe("25");
    await press(programLine()!.querySelector("button")!);
    expect(home.askedOfThisComputer).toEqual(["download moonshine", "cancel moonshine"]);
    expect(programLine()!.textContent).toBe("What the models run on12 MBDownload");
  });

  it("shows the program's size and no Download in a preset nobody uses", async () => {
    home.downloaded = true;
    home.programStillToCome = { left: 12 * MB, arriving: false };
    await open("daily-calls");
    expect(programLine()!.textContent).toBe("What the models run on12 MB");
    expect(programLine()!.querySelector("button")).toBeNull();
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The call12 MB to downloadUse for calls");
  });

  it("says where the download of the program failed, and carries on from there on Resume", async () => {
    home.downloaded = true;
    home.programStillToCome = { left: 1 * MB, arriving: false, failed: true };
    await open("daily-calls");
    expect(programLine()!.querySelector("[role='alert']")!.textContent).toBe("Download failed at 11 of 12 MB.");
    expect(part("hears").textContent).toBe("HearsTurns what you say into text.Moonshine");
    await press([...programLine()!.querySelectorAll("button")].find((one) => one.textContent === "Resume")!);
    expect(home.askedOfThisComputer).toEqual(["download moonshine"]);
    expect(programLine()!.textContent).toBe("What the models run onDownloading, 3 of 12 MBCancel");
  });

  it("names the program under the card when calls wait for nothing else", async () => {
    home.downloaded = true;
    home.programStillToCome = { left: 12 * MB, arriving: false };
    home.presets = { ...home.presets, inUse: "daily-calls" };
    await open("daily-calls");
    expect(underTheCall()).toBe("Calls can't start until the program the models run on is downloaded.");
  });

  it("shows the program's line with its size and no button of its own while a model is missing too", async () => {
    home.programStillToCome = { left: 12 * MB, arriving: false };
    await open("daily-calls");
    expect(programLine()!.textContent).toBe("What the models run on12 MB");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The call197 MB to downloadUse for calls");
  });

  it("counts what both models run on, each file once, before the download and while it runs", async () => {
    const shared = { path: "shared", bytes: 2 * MB, bytesLeft: 2 * MB }, forMoonshine = { path: "moonshine", bytes: 4 * MB, bytesLeft: 4 * MB }, forKokoro = { path: "kokoro", bytes: 6 * MB, bytesLeft: 6 * MB };
    home.programStillToCome = { left: 12 * MB, arriving: false };
    home.programFiles = { moonshine: [shared, forMoonshine], kokoro: [shared, forKokoro] };
    await open("daily-calls");
    expect(programLine()!.textContent).toBe("What the models run on12 MB");
    home.downloading = true;
    home.programFiles = { moonshine: [{ ...shared, bytesLeft: 0 }, { ...forMoonshine, bytesLeft: 1 * MB }], kokoro: [{ ...shared, bytesLeft: 0 }, forKokoro] };
    await open("daily-calls");
    expect(programLine()!.textContent).toBe("What the models run onDownloading, 5 of 12 MB");
  });

  it("has no line for the program once the program is there", async () => {
    home.downloaded = true;
    await open("daily-calls");
    expect(programLine()).toBeNull();
  });

  it("says In use once the files of the preset picked for calls are there", async () => {
    home.presets = { ...home.presets, inUse: "daily-calls" };
    home.downloaded = true;
    await open("daily-calls");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn useStop using");
    expect(underTheCall()).toBe("Changes to your own preset are saved as you make them.");
  });

  it("says calls wait for an AI when none is signed in", async () => {
    home.downloaded = true;
    home.thinking = "none-signed-in";
    await open("daily-calls");
    expect(part("thinks").querySelector('[role="alert"]')!.textContent).toBe("No AI is signed in to think.");
    expect(underTheCall()).toBe("Calls can't start until an AI is signed in.");
    expect(button("Use for calls")!.disabled).toBe(true);
  });

  it("says which model is gone and that calls wait for a model that can think", async () => {
    home.downloaded = true;
    home.thinking = "model-gone";
    await open("daily-calls");
    expect(part("thinks").querySelector('[role="alert"]')!.textContent).toMatch(/ no longer has Claude Haiku 5\.5\. Pick another model\.$/);
    expect(button("Sign in")).toBeUndefined();
    expect(underTheCall()).toBe("Calls can't start until a model that can think is picked.");
  });

  it("asks for a model to think with when none was picked and the usual one can't answer", async () => {
    home.downloaded = true;
    home.thinking = "nothing-picked";
    await open("daily-calls");
    expect(part("thinks").querySelector('[role="alert"]')!.textContent).toBe("Pick a model to think with.");
    expect(underTheCall()).toBe("Calls can't start until a model that can think is picked.");
  });

  it("stops taking calls with a preset on Stop using", async () => {
    home.presets = { ...home.presets, inUse: "daily-calls" };
    home.downloaded = true;
    await open("daily-calls");
    await press(button("Stop using")!);
    expect(home.presets.inUse).toBeNull();
    expect(theCall().textContent).not.toContain("In use");
    expect(button("Use for calls")).not.toBeUndefined();
  });

  it("follows a rename, a switch and a delete made in another window", async () => {
    home.downloaded = true;
    await open("daily-calls");
    home.presets = { ...home.presets, inUse: "daily-calls", own: home.presets.own.map((one) => (one.id === "daily-calls" ? { ...one, name: "Evening calls" } : one)) };
    await savedElsewhere();
    expect(pageTitle()).toBe("Evening calls");
    expect(theCall().textContent).toContain("In use");
    home.presets = { ...home.presets, inUse: null, own: [] };
    await savedElsewhere();
    expect(document.querySelector("[data-voice-page]")).toBeNull();
    expect(document.querySelectorAll("[data-voice-preset]").length).toBe(3);
    expect(document.querySelector('[data-voice-preset="computer"] [data-row-hint]')!.textContent).toBe("Moonshine hears, Claude Sonnet 5 thinks, Kokoro speaks");
  });

  it("empties the key field when the person goes from one part's missing key to the other's", async () => {
    const twoKeys = mix("two-keys", "Two keys", "elevenlabs");
    home.presets = { ...home.presets, own: [{ ...twoKeys, parts: { ...twoKeys.parts, hears: { from: "deepgram" } } } as WirePreset] };
    await open("two-keys");
    await press(part("hears").querySelector("button")!);
    expect(document.activeElement).toBe(keyField("deepgram"));
    await type(keyField("deepgram")!, "typed-for-deepgram");
    await press(part("speaks").querySelector("button")!);
    expect(keyField("deepgram")).toBeNull();
    expect(keyField("elevenlabs")!.value).toBe("");
  });

  it("shows a person's own live voice, with its key field while the key is missing", async () => {
    home.services = home.services.map((one) => (one.id === "gemini" ? service("gemini", false) : one));
    home.presets = { ...home.presets, own: [{ id: "my-live", name: "My live voice", parts: { live: "gemini" }, runs: "on-the-service", models: { live: "Gemini 4 Live" }, needs: [] }] };
    await open("my-live");
    expect(pageTitle()).toBe("My live voice");
    expect(theCall().querySelector("[data-voice-live-rows]")!.textContent).toContain("Gemini 4 Live");
    expect(keyField("gemini")).not.toBeNull();
    expect(button("Use for calls")!.disabled).toBe(true);
  });

  it("does not call a built-in preset in use once its key is gone, and says which part misses it", async () => {
    home.presets = { ...home.presets, inUse: "deepgram" };
    await open("deepgram");
    expect(theCall().textContent).not.toContain("In use");
    expect(part("hears").querySelector('[role="alert"]')!.textContent).toBe("Deepgram needs a key before it can hear.");
    expect(underTheCall()).toBe("Calls can't start until Deepgram has a key.");
    expect(part("hears").querySelector("[data-voice-part-add-key]")).toBeNull();
  });

  it("does not call a person's own preset in use once the key of what speaks is gone, offers the key at Speaks and still lets them stop using it", async () => {
    home.downloaded = true;
    home.presets = { ...home.presets, inUse: "with-elevenlabs" };
    await open("with-elevenlabs");
    expect(theCall().textContent).not.toContain("In use");
    expect(button("Stop using")!.disabled).toBe(false);
    expect(underTheCall()).toBe("Calls can't start until ElevenLabs has a key.");
    expect(part("speaks").querySelector('[role="alert"]')!.textContent).toBe("ElevenLabs needs a key before it can speak.");
    expect(part("speaks").querySelector("[data-voice-part-add-key]")!.textContent).toBe("Add key");
  });

  it("explains a refused Delete at the Delete button and stays on the page", async () => {
    home.refusesToDelete = true;
    await open("daily-calls");
    await press(button("Delete")!);
    expect(button("Delete")!.closest("[data-setting-row]")!.querySelector('[role="alert"]')).not.toBeNull();
    expect(pageTitle()).toBe("Daily calls");
  });

  it("gives the keyboard back to Rename when the name field closes", async () => {
    await open("daily-calls");
    await press(button("Rename")!);
    await press(button("Cancel")!);
    expect(document.activeElement).toBe(button("Rename"));
  });

  it("shows a person's own preset as what hears, thinks and speaks, and takes calls once they use it", async () => {
    await open("daily-calls");
    expect(pageTitle()).toBe("Daily calls");
    expect((["hears", "thinks", "speaks"] as const).map((name) => part(name).textContent)).toEqual([
      "HearsTurns what you say into text.120 MBMoonshine", "ThinksAnswers on the call and hands work to your bot.Claude Haiku 5.5", "SpeaksTurns the answers into speech.65 MBKokoro",
    ]);
    expect(theCall().textContent).not.toContain("In use");
    await press(button("Use for calls")!);
    expect(home.presets.inUse).toBe("daily-calls");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn useStop using");
    expect(button("Use for calls")).toBeUndefined();
  });

  it("says why when the server refuses to use a preset, and leaves it unused", async () => {
    home.refusesToUse = "Calls can't use a preset that mixes services yet.";
    home.downloaded = true;
    await open("daily-calls");
    await press(button("Use for calls")!);
    expect(theCall().querySelector('[role="alert"]')!.textContent).toBe("Calls can't use a preset that mixes services yet.");
    expect(theCall().textContent).not.toContain("In use");
  });

  it("renames a person's own preset, and keeps the old name on Cancel or Escape", async () => {
    await open("daily-calls");
    await press(button("Rename")!);
    const field = () => document.querySelector<HTMLInputElement>('input[aria-label="Preset name"]')!;
    expect(field().value).toBe("Daily calls");
    await type(field(), "   ");
    expect(button("Save")!.disabled).toBe(true);
    await type(field(), "Morning calls");
    await press(button("Cancel")!);
    expect(pageTitle()).toBe("Daily calls");
    await press(button("Rename")!);
    await type(field(), "Morning calls");
    await press(button("Save")!);
    expect(home.changeSent).toEqual({ name: "Morning calls" });
    expect(home.presets.own[0]!.name).toBe("Morning calls");
    expect(pageTitle()).toBe("Morning calls");
    expect(field()).toBeNull();
  });

  it("deletes the preset in use, goes back to the list, and the list marks none in use", async () => {
    home.downloaded = true;
    home.presets = { ...home.presets, inUse: "daily-calls" };
    await open("daily-calls");
    expect(theCall().textContent).toContain("In use");
    await press(button("Delete")!);
    expect(home.presets.own.map((one) => one.id)).toEqual(["with-elevenlabs"]);
    const rows = [...document.querySelectorAll("[data-voice-preset]")];
    expect(rows.map((row) => row.getAttribute("data-voice-preset"))).toEqual(["gemini", "deepgram", "computer", "with-elevenlabs"]);
    expect(rows.filter((row) => row.textContent!.includes("In use"))).toEqual([]);
  });

  it("names the part that still needs a key, takes the key on the same page, and can then be used", async () => {
    await open("with-elevenlabs");
    expect(part("speaks").querySelector('[role="alert"]')!.textContent).toBe("ElevenLabs needs a key before it can speak.");
    expect(button("Use for calls")!.disabled).toBe(true);
    expect(underTheCall()).toBe("Calls can't start until ElevenLabs has a key.");
    await press(button("Add key")!);
    await type(document.querySelector<HTMLInputElement>('[data-voice-key="elevenlabs"] input')!, "stand-in-key-not-real");
    await saveTheKey();
    expect(part("speaks").querySelector('[role="alert"]')).toBeNull();
    expect(button("Add key")).toBeUndefined();
    expect(underTheCall()).toBe("Changes to your own preset are saved as you make them.");
    expect(button("Use for calls")!.disabled).toBe(false);
  });

  it("takes a built-in service's missing key on its own page", async () => {
    await open("deepgram");
    expect(button("Use for calls")!.disabled).toBe(true);
    expect(part("hears").textContent).toContain("Flux");
    await type(document.querySelector<HTMLInputElement>('[data-voice-key="deepgram"] input')!, "stand-in-key-not-real");
    await saveTheKey();
    expect(document.querySelector("[data-voice-key-saved]")).not.toBeNull();
    expect(button("Use for calls")!.disabled).toBe(false);
  });

  it("says nothing about a missing key while the key is checked, and says it again once the key is refused", async () => {
    let answerTheCheck!: (verdict: KeyVerdict) => void;
    home.keyVerdict = new Promise((resolve) => { answerTheCheck = resolve; });
    await open("deepgram");
    await type(keyField("deepgram")!, "stand-in-key-not-real");
    await press(button("Save key")!);
    expect(theCall().querySelector('[role="alert"]')).toBeNull();
    expect(theCall().textContent).not.toContain("has a key");
    await act(async () => answerTheCheck({ ok: false, reason: "refused" }));
    await settle();
    expect(part("hears").querySelector('[role="alert"]')!.textContent).toBe("Deepgram needs a key before it can hear.");
    expect(underTheCall()).toBe("Calls can't start until Deepgram has a key.");
  });

  it("says nothing about a missing key while the page is read again after the key was saved", async () => {
    await open("deepgram");
    await type(keyField("deepgram")!, "stand-in-key-not-real");
    let answerThePresets!: () => void;
    home.presetsWaitFor = new Promise((resolve) => { answerThePresets = resolve; });
    await saveTheKey();
    expect(document.querySelector("[data-voice-key-saved]")).not.toBeNull();
    expect(theCall().querySelector('[role="alert"]')).toBeNull();
    await act(async () => answerThePresets());
    await settle();
    expect(theCall().querySelector('[role="alert"]')).toBeNull();
    expect(button("Use for calls")!.disabled).toBe(false);
  });

  it("offers a live voice one model for all three parts", async () => {
    await open("gemini");
    expect(pageTitle()).toBe("Gemini Live");
    const rows = theCall().querySelector("[data-voice-live-rows]")!;
    expect([...rows.querySelectorAll("[data-row-title]")].map((title) => title.textContent)).toEqual(["Hears", "Thinks", "Speaks"]);
    expect([...rows.querySelectorAll("[data-settings-select]")].map((picker) => picker.textContent)).toEqual(["Gemini Live 1"]);
    expect(underTheCall()).toBe("One model does all three, so they can't be mixed here.");
  });

  const GROQ_HEARS = { from: "groq", hasKey: true, rest: "listed", recommended: { id: "whisper-large-v3-turbo", name: "Whisper Large v3 Turbo" }, models: [] } as const;
  const dictationSays = () => dictation().querySelector("[data-row-hint]")!.textContent;
  const dictationPicker = () => dictation().querySelector<HTMLElement>("[data-voice-part-list]")!;

  it("says on the page of a live voice that does not take the calls what the Voice page says about dictation", async () => {
    home.presets = { ...home.presets, inUse: "deepgram", dictation: { offers: [GROQ_HEARS], now: { hears: { from: "deepgram" }, name: "Nova-3", needs: [] }, callsHear: { from: "deepgram", name: "Nova-3" } } };
    await open("gemini");
    expect(dictation().querySelector("[data-settings-heading]")!.textContent).toBe("Dictation");
    expect(dictation().querySelector("[data-row-title]")!.textContent).toBe("Hears");
    expect(dictationSays()).toBe("Dictation uses only this part. Now: Deepgram Nova-3.");
    expect(dictationPicker().textContent).toBe("Same as calls");
  });

  it("says that dictation has its own Hears while a live voice takes the calls, and saves what the person picks there", async () => {
    home.presets = { ...home.presets, inUse: "gemini", dictation: { offers: [GROQ_HEARS], now: null } };
    await open("gemini");
    expect(dictationSays()).toBe("A live voice can't do dictation, so dictation has its own.");
    expect(dictationPicker().textContent).toBe("Choose model");
    await press(dictationPicker());
    home.presets = { ...home.presets, dictation: { ...home.presets.dictation, now: { hears: { from: "groq", model: "whisper-large-v3-turbo" }, name: "Whisper Large v3 Turbo", needs: [] } } };
    await press(document.querySelector('[data-voice-part-list-row="groq"]')!);
    expect(home.voice.dictationHears).toEqual({ from: "groq", model: "whisper-large-v3-turbo" });
    expect(dictationPicker().textContent).toBe("Whisper Large v3 Turbo");
    expect(dictationSays()).toBe("A live voice can't do dictation, so dictation has its own.");
  });

  it("shows each download's size and the total before the voice on this computer is downloaded", async () => {
    await open("local");
    expect(part("hears").textContent).toContain("120 MB");
    expect(part("speaks").textContent).toContain("65 MB");
    expect(document.querySelector("[data-voice-page]")!.textContent).toBe("On this computerMoonshine hears, Claude Sonnet 5 thinks, Kokoro speaks");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The call185 MB to downloadUse for calls");
  });

  it("starts the download and takes calls when the voice on this computer is used before it is there", async () => {
    await open("local");
    await press(button("Use for calls")!);
    expect(home.downloading).toBe(true);
    expect(home.presets.inUse).toBe("computer");
    expect(theCall().querySelector("[data-settings-group-head]")!.textContent).toBe("The callIn useStop using");
    expect(underTheCall()).toBe("Calls start when the download ends.");
  });

  it("puts a preset in use from the phone app without downloading anything or offering to", async () => {
    document.documentElement.dataset.mobileApp = "1";
    try {
      await open("daily-calls");
      await press(button("Use for calls")!);
      expect(home.presets.inUse).toBe("daily-calls");
      expect(home.downloading).toBe(false);
      expect(button("Download")).toBeUndefined();
      expect(underTheCall()).toBe("Calls can't start until Moonshine and Kokoro are downloaded.");
    } finally {
      delete document.documentElement.dataset.mobileApp;
    }
  });

  it("offers no way to choose the voice on this computer where the computer cannot run it", async () => {
    home.canRunOnThisComputer = false;
    await open("local");
    expect(document.querySelector("[data-voice-page]")!.textContent).toBe("On this computerNot available for this kind of computer");
    expect(document.querySelectorAll("button").length).toBe(0);
  });
});
