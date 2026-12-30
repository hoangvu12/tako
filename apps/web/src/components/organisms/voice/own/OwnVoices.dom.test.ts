// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DictationForWork, OwnVoice, OwnVoiceWork, Recording, WorkState } from "../../../../../../../packages/shared/own-voices";
import { SENTENCES_TO_READ } from "../../../../../../../packages/shared/own-voice-sentences";
import type { OfferedModel } from "../../../../../../../packages/shared/voice-presets";
import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider } from "@/state/store";
import { OwnVoicesInSettings } from "./OwnVoicesInSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const model = (id: string, name: string, more: object = {}): OfferedModel => ({ id, name, languages: ["en", "de"], onComputer: { downloadedAs: id, bytes: 100 * MB, state: { phase: "ready" }, ...more } });
const READ: Recording = { name: "My voice", seconds: 8, bars: [0.4, 0.8, 0.2], read: true, noisy: false };
const FROM_A_FILE: Recording = { ...READ, name: "Holiday.m4a", seconds: 42, read: false };
const voice = (more: Partial<OwnVoice> = {}): OwnVoice => ({ id: "own-1", name: "My voice", madeWith: "pokka-mini", madeAt: 1, worksWith: ["pokka-mini"], recording: { name: "My voice", seconds: 8 }, usedBy: [], ...more });
const NO_WORDS_NEEDED: DictationForWork = { state: "not-needed" };

let root: Root, voices: OwnVoice[], work: OwnVoiceWork | null, sent: { does: string; body?: unknown }[], refusal: string | null, next: WorkState[], dictation: DictationForWork, insteadOf: string | undefined, copies: boolean, unknownToPokka: string | undefined;

const madeFrom = (recording: Recording | null, state: WorkState): OwnVoiceWork => ({
  id: "work-1", name: recording?.read === false ? "Holiday" : "My voice", model: "pokka-mini", askedBy: null, forBot: null, recording, state,
  models: [
    { id: "pokka-mini", name: "Pokka Mini", dictation: NO_WORDS_NEEDED, missing: { bytes: insteadOf ? 162 * MB : 0, parts: [] }, ...(insteadOf ? { insteadOf } : {}), ...(unknownToPokka ? { cannotCopyTheLanguage: unknownToPokka } : {}) },
    { id: "neutts", name: "NeuTTS Mini 1", dictation, missing: { bytes: 0, parts: [] }, ...(insteadOf ? { insteadOf } : {}) },
  ],
});
const ready = (more: Partial<Extract<WorkState, { phase: "ready" }>> = {}): WorkState => ({ phase: "ready", voice: voice(), part: { from: 3, to: 12 }, words: null, otherParts: [{ from: 20, to: 29 }], ...more });

function own(path: string, method: string, asked: URLSearchParams, body: unknown): Response {
  if (method === "GET") return Response.json({ voices, works: work ? [work] : [] });
  const isSound = path === "/api/voice/own/works" || path.endsWith("/recording");
  sent.push({ does: `${method} ${path.slice("/api/voice/own".length)}`, ...(isSound ? { body: Object.fromEntries(asked) } : body ? { body } : {}) });
  if (refusal) return Response.json({ error: refusal }, { status: 400 });
  if (path.endsWith("/words")) return Response.json({ words: "The words of the other part." });
  if (isSound) work = madeFrom(asked.has("read") ? READ : FROM_A_FILE, next.shift() ?? { phase: "waiting-for-yes" });
  else if (method === "POST") work = { ...work!, state: next.shift()! };
  else if (path.includes("/works/")) work = null;
  else if (method === "DELETE") voices = voices.filter(({ id }) => !path.endsWith(id));
  else return Response.json(voices[0] = { ...voices[0]!, ...(body as object) });
  return Response.json(work ?? {});
}

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  [voices, work, sent, refusal, next, dictation, insteadOf, copies, unknownToPokka] = [[], null, [], null, [], NO_WORDS_NEEDED, undefined, true, undefined];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const { pathname, searchParams } = new URL(String(input), "http://tako.test"), speaks = [model("pokka-mini", "Pokka Mini", { copiesVoices: copies }), model("neutts", "NeuTTS Mini 1", { copiesVoices: copies })];
    if (pathname.startsWith("/api/voice/own")) return own(pathname, init?.method ?? "GET", searchParams, typeof init?.body === "string" ? JSON.parse(init.body) : undefined);
    if (pathname === "/api/voice/local") return Response.json({ available: true, size: 0, model: { phase: "ready" }, speeds: { kind: "words" }, voices: [], defaultVoice: "", program: { bytes: 0 }, models: [] });
    if (pathname === "/api/voice/parts") return Response.json({ thinks: [], hears: [], speaks: [{ from: "local", hasKey: true, rest: "listed", recommended: speaks[0], models: speaks }] });
    return new Promise<Response>(() => {});
  }));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show(): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(OwnVoicesInSettings))));
  await settle();
}
const text = () => document.body.textContent ?? "";
const nameOf = (one: Element) => one.getAttribute("aria-label") ?? one.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button, [role='tab'], [role='radio'], [role='menuitem']")].filter((one) => nameOf(one).startsWith(name)).at(-1);
const press = async (name: string) => { await act(async () => button(name)!.click()); await settle(); };
const window_ = () => document.querySelector("[role='dialog'], [role='alertdialog']");
const isOff = (name: string) => button(name)!.disabled || button(name)!.getAttribute("aria-disabled") === "true";
const type = async (field: HTMLInputElement | HTMLTextAreaElement, words: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, words);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const tick = async (words: string) => {
  const label = [...document.querySelectorAll("label")].find((one) => one.textContent!.startsWith(words))!;
  await act(async () => label.querySelector<HTMLElement>("[role='checkbox']")!.click());
  await settle();
};
const giveAFile = async (name = "Holiday.m4a") => {
  if (button("Upload")) await press("Upload");
  const picker = document.querySelector<HTMLInputElement>("input[type='file']")!;
  Object.defineProperty(picker, "files", { configurable: true, value: [new File(["sound"], name, { type: "audio/mp4" })] });
  await act(async () => picker.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
};
const openWith = async (now: OwnVoiceWork) => { work = now; await show(); await press("Add a voice"); };
const YES = "This is my voice";

function microphoneThat(answers: () => Promise<MediaStream>) {
  let hear: ((event: unknown) => void) | null = null;
  const node = { connect() {}, disconnect() {}, set onaudioprocess(heard: typeof hear) { hear = heard; } };
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: answers, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } }));
  vi.stubGlobal("AudioContext", class { destination = {}; createMediaStreamSource = () => node; createScriptProcessor = () => node; resume = async () => {}; close = async () => {}; });
  return { says: (seconds: number) => act(async () => hear!({ inputBuffer: { getChannelData: () => new Float32Array(seconds * 24_000).fill(0.2) } })) };
}
const opens = async () => ({ getTracks: () => [{ stop() {} }] }) as unknown as MediaStream;
let microphone: ReturnType<typeof microphoneThat>;
const readFor = async (seconds: number) => {
  microphone = microphoneThat(opens);
  await show();
  await press("Add a voice");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await act(async () => document.querySelector<HTMLElement>("[data-voice-own-record]")!.click());
  await settle();
  await act(async () => vi.advanceTimersByTime(3_000));
  await microphone.says(seconds);
  await press("Stop");
};

describe("a voice of your own", () => {
  it("is not offered where no model copies voices", async () => {
    copies = false;
    await show();
    expect(text()).toBe("");
  });

  it("is made from a sentence read out loud, with the name and the yes of the person", async () => {
    next = [{ phase: "waiting-for-yes" }, { phase: "working", step: "making", done: 0.6 }];
    await readFor(8);
    expect(sent).toEqual([{ does: "POST /works", body: { name: "My voice", model: "pokka-mini", read: SENTENCES_TO_READ.en[0], language: "en" } }]);
    expect(text()).toContain("Clear and long enough");
    await press("Next");
    await type(document.querySelector<HTMLInputElement>("[role='dialog'] input:not([type='checkbox'])")!, "  Evening voice ");
    await tick(YES);
    await press("Make the voice");
    expect(sent.at(-1)).toEqual({ does: "POST /works/work-1/make", body: { name: "Evening voice", model: "pokka-mini", keepRecording: true, speakerAgreed: true } });
    expect(text()).toContain("Pokka Mini is copying the voice");
  });

  it("goes with the sentence that is shown when the recording ends, for a second recording too, and keeps the name", async () => {
    await readFor(8);
    await press("Next");
    await type(document.querySelector<HTMLInputElement>("[role='dialog'] input:not([type='checkbox'])")!, "Dad");
    await press("Back");
    await press("Another sentence");
    await press("Record again");
    expect(isOff("Another sentence")).toBe(true);
    await act(async () => vi.advanceTimersByTime(3_000));
    await microphone.says(8);
    await press("Stop");
    expect(sent.at(-1)).toEqual({ does: "PUT /works/work-1/recording", body: { name: "My voice", read: SENTENCES_TO_READ.en[1], language: "en" } });
    await press("Next");
    expect(document.querySelector<HTMLInputElement>("[role='dialog'] input:not([type='checkbox'])")!.value).toBe("Dad");
  });

  it("lets go of the microphone when the person goes to Upload", async () => {
    let isOn = true;
    microphone = microphoneThat(async () => ({ getTracks: () => [{ stop() { isOn = false; } }] }) as unknown as MediaStream);
    await show();
    await press("Add a voice");
    await act(async () => document.querySelector<HTMLElement>("[data-voice-own-record]")!.click());
    await settle();
    expect(isOn).toBe(true);
    await press("Upload");
    expect(isOn).toBe(false);
  });

  it("says that another program may use a microphone that doesn't start", async () => {
    microphoneThat(async () => { throw new DOMException("busy", "NotReadableError"); });
    await show();
    await press("Add a voice");
    await act(async () => document.querySelector<HTMLElement>("[data-voice-own-record]")!.click());
    await settle();
    expect(text()).toContain("The microphone didn’t start.");
  });

  it("is not sent when only three seconds were read", async () => {
    await readFor(3);
    expect(text()).toContain("That was only 3 seconds. Read the whole sentence.");
    expect(sent).toEqual([]);
    expect(isOff("Next")).toBe(true);
  });

  it("asks for a microphone Tako may use, and offers a file instead", async () => {
    microphoneThat(async () => { throw new DOMException("no", "NotAllowedError"); });
    await show();
    await press("Add a voice");
    await act(async () => document.querySelector<HTMLElement>("[data-voice-own-record]")!.click());
    await settle();
    expect(text()).toContain("The microphone is off for Tako.");
    await press("Upload a recording");
    expect(text()).toContain("Tako finds the best part by itself");
  });

  it("goes from a file straight to its name, and waits for the yes", async () => {
    await show();
    await press("Add a voice");
    await giveAFile();
    expect(sent).toEqual([{ does: "POST /works", body: { name: "Holiday.m4a", model: "pokka-mini" } }]);
    expect(document.querySelector<HTMLInputElement>("[role='dialog'] input:not([type='checkbox'])")!.value).toBe("Holiday");
    await press("Make the voice");
    expect(text()).toContain("Tick this first.");
    expect(sent).toHaveLength(1);
  });

  it.each<[WorkState, string]>([
    [{ phase: "refused", why: "too-little-speech", seconds: 3.4, needs: 5 }, "“Holiday.m4a” has only 3 seconds of clear speech. Tako needs at least 5."],
    [{ phase: "refused", why: "no-sound" }, "“Holiday.m4a” has no sound."],
    [{ phase: "refused", why: "cannot-open" }, "Tako can’t open “Holiday.m4a”. Choose another recording or video."],
    [{ phase: "refused", why: "too-long" }, "“Holiday.m4a” is too long. Choose a shorter one."],
  ])("says why a file is refused, and takes another for the same voice", async (state, says) => {
    next = [state];
    await show();
    await press("Add a voice");
    await giveAFile();
    expect(text()).toContain(says);
    await giveAFile("Birthday.m4a");
    expect(sent.at(-1)).toEqual({ does: "PUT /works/work-1/recording", body: { name: "Birthday.m4a" } });
    expect(text()).toContain("Name the voice");
  });

  it("asks which model copies when the one on calls can't, and says what it downloads", async () => {
    insteadOf = "Kokoro";
    next = [{ phase: "waiting-for-yes" }, { phase: "downloading", received: 34 * MB, bytes: 162 * MB }];
    await show();
    await press("Add a voice");
    await giveAFile();
    await tick(YES);
    await tick("Keep the recording");
    await press("Make the voice");
    expect(text()).toContain("Kokoro, which speaks on your calls now, can’t.");
    await press("Download and make");
    expect(sent.at(-1)!.body).toEqual({ name: "Holiday", model: "pokka-mini", keepRecording: false, speakerAgreed: true });
    expect(text()).toContain("Downloading, 34 of 162 MB");
  });

  it("goes on after its window was closed, and is there when the window opens again", async () => {
    await openWith(madeFrom(READ, { phase: "working", step: "comparing", done: 0.9 }));
    expect(text()).toContain("Keeping the copy that sounds most like it");
    await press("Close");
    expect(sent).toEqual([]);
    await press("Add a voice");
    expect(text()).toContain("Keeping the copy that sounds most like it");
    await press("Cancel");
    expect(sent).toEqual([{ does: "DELETE /works/work-1" }]);
  });

  it("offers a bot's own unfinished work only to that bot's card", async () => {
    await openWith({ ...madeFrom(READ, { phase: "working", step: "making", done: 0.5 }), askedBy: { botId: "nova", threadId: "thread-nova" } });
    expect(text()).toContain("Read this out loud");
  });

  it("asks for a dictation that knows the language, and goes on with it", async () => {
    next = [{ phase: "working", step: "writing-down", done: 0.3 }];
    await openWith(madeFrom(FROM_A_FILE, { phase: "asks-dictation", language: "fr", now: "Peel", offers: [{ from: "local", model: "tinyasr", name: "TinyASR", bytesLeft: 32 * MB }] }));
    expect(text()).toContain("Peel doesn’t know French");
    await press("Go on");
    expect(sent).toEqual([{ does: "POST /works/work-1/dictation", body: { dictation: { from: "local", model: "tinyasr" } } }]);
  });

  it("asks for another model when the one in use can't copy the recording's language", async () => {
    unknownToPokka = "ar";
    next = [{ phase: "waiting-for-yes" }, { phase: "working", step: "making", done: 0.6 }];
    await show();
    await press("Add a voice");
    await giveAFile();
    await tick(YES);
    await press("Make the voice");
    expect(text()).toContain("Pokka Mini doesn’t know Arabic");
    await press("Make the voice");
    expect(sent.at(-1)).toMatchObject({ does: "POST /works/work-1/make", body: { model: "neutts" } });
  });

  it("asks nothing about models for a second file after one was picked for the first", async () => {
    insteadOf = "Kokoro";
    await show();
    await press("Add a voice");
    await giveAFile();
    await tick(YES);
    await press("Make the voice");
    await act(async () => document.querySelector<HTMLElement>("[data-voice-own-model='neutts'] [role='radio']")!.click());
    await press("Back");
    await press("Back");
    insteadOf = undefined;
    next = [{ phase: "waiting-for-yes" }, { phase: "working", step: "making", done: 0.6 }];
    await giveAFile("Evening.m4a");
    await tick(YES);
    await press("Make the voice");
    expect(sent.at(-1)).toMatchObject({ does: "POST /works/work-1/make", body: { model: "pokka-mini" } });
  });

  it("does not offer the dictation again that doesn't know the language", async () => {
    dictation = { state: "none-picked" };
    next = [{ phase: "waiting-for-yes" }, { phase: "asks-dictation", language: "fr", now: "Peel", offers: [{ from: "local", model: "tinyasr", name: "TinyASR", bytesLeft: 32 * MB }] }, { phase: "working", step: "writing-down", done: 0.3 }];
    await show();
    await press("Add a voice");
    await giveAFile();
    await tick(YES);
    await press("Make the voice");
    await press("Go on");
    expect(sent.at(-1)!.body).toEqual({ dictation: { from: "local", model: "tinyasr" } });
  });

  it("names the models that need no dictation when none knows the language", async () => {
    dictation = { state: "here", name: "Peel", bytesLeft: 0 };
    await openWith(madeFrom(FROM_A_FILE, { phase: "asks-dictation", language: "ja", now: "Peel", offers: [] }));
    expect(text()).toContain("No dictation you can use here knows Japanese.");
    expect(button("Go on")).toBeUndefined();
  });

  it("is made again from the next best part of the file", async () => {
    next = [{ phase: "working", step: "making", done: 0.5 }];
    await openWith(madeFrom(FROM_A_FILE, ready()));
    expect(text()).toContain("Here’s your voice");
    await press("Try another take");
    await press("Make it again");
    expect(sent).toEqual([{ does: "POST /works/work-1/again", body: { part: { from: 20, to: 29 } } }]);
  });

  it("is made again with the words the person corrected", async () => {
    next = [{ phase: "working", step: "making", done: 0.5 }];
    await openWith(madeFrom(FROM_A_FILE, ready({ words: "Well, went I was young." })));
    await press("Fix the text");
    await type(document.querySelector("textarea")!, "Well, when I was young.");
    await press("Make it again");
    expect(sent).toEqual([{ does: "POST /works/work-1/again", body: { part: { from: 3, to: 12 }, words: "Well, when I was young." } }]);
  });

  it("writes down the words of another part before that part is used", async () => {
    await openWith(madeFrom(FROM_A_FILE, ready({ words: "The words of the first part." })));
    await press("Try another take");
    expect(sent).toEqual([{ does: "POST /works/work-1/words", body: { part: { from: 20, to: 29 } } }]);
    await vi.waitFor(async () => { await settle(); expect(document.querySelector("textarea")!.value).toBe("The words of the other part."); });
  });

  it("can be tried again when making it failed, without another recording", async () => {
    next = [{ phase: "working", step: "making", done: 0.1 }];
    await openWith(madeFrom(READ, { phase: "failed", why: "model" }));
    expect(text()).toContain("Pokka Mini couldn’t copy this recording.");
    await press("Try again");
    expect(sent).toEqual([{ does: "POST /works/work-1/again", body: {} }]);
  });

  it("only takes a new recording when the old one is gone", async () => {
    await openWith(madeFrom(READ, { phase: "failed", why: "recording-gone" }));
    expect(button("Try again")).toBeUndefined();
    await press("Record again");
    expect(text()).toContain("Read this out loud");
  });

  it("shows why it could not be started, and keeps what was filled in", async () => {
    await show();
    await press("Add a voice");
    await giveAFile();
    await tick(YES);
    refusal = "There isn't enough free space.";
    await press("Make the voice");
    expect(window_()!.querySelector("[role='alert']")!.textContent).toContain("There isn't enough free space.");
    expect(isOff("Make the voice")).toBe(false);
  });
});

describe("the voices of your own in settings", () => {
  beforeEach(() => { voices = [voice({ usedBy: [{ botId: "nova", name: "Nova" }, { botId: "quill", name: "Quill" }] }), voice({ id: "own-2", name: "Grandpa", recording: null })]; });

  it("say which bots speak with them", async () => {
    await show();
    expect(text()).toContain("My voiceNova and Quill speak with it");
    expect(text()).toContain("GrandpaNo bot speaks with it");
  });

  it("take another name", async () => {
    await show();
    await press("More for My voice");
    await press("Rename");
    await type(document.querySelector<HTMLInputElement>("[role='dialog'] input")!, "Evening voice ");
    await press("Save");
    expect(sent).toEqual([{ does: "PATCH /own-1", body: { name: "Evening voice" } }]);
    expect(text()).toContain("Evening voiceNova and Quill speak with it");
    expect(window_()).toBeNull();
  });

  it("are deleted after a question that says what goes with them", async () => {
    await show();
    await press("More for My voice");
    await press("Delete");
    expect(window_()!.textContent).toContain("The recording is deleted too. Nova and Quill speak with ready-made voices from then on.");
    expect(sent).toEqual([]);
    await press("Delete voice");
    expect(sent).toEqual([{ does: "DELETE /own-1" }]);
    expect(text()).not.toContain("My voice");
  });

  it("stay when deleting them fails, and say why", async () => {
    refusal = "Tako is busy.";
    await show();
    await press("More for My voice");
    await press("Delete");
    await press("Delete voice");
    expect(window_()!.textContent).toContain("Tako is busy.");
  });
});
