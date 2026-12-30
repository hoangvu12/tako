// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { OwnVoice, OwnVoiceCard, OwnVoiceWork, Recording, WorkState } from "../../../../../../../../packages/shared/own-voices";
import { SENTENCES_TO_READ } from "../../../../../../../../packages/shared/own-voice-sentences";
import type { OfferedModel } from "../../../../../../../../packages/shared/voice-presets";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { OtherDeviceContext } from "@/lib/other-device";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { StoreProvider, useStore, type Bot } from "@/state/store";
import { OwnVoiceMessage } from "./OwnVoiceMessage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MB = 1_000_000;
const NOVA = { botId: "nova", name: "Nova" }, BASIL = { botId: "basil", name: "Basil" };
const READ: Recording = { name: "My voice", seconds: 8, bars: [0.4, 0.8, 0.2], read: true, noisy: false };
const FROM_A_FILE: Recording = { ...READ, name: "Holiday.m4a", seconds: 42, read: false };
const VOICE: OwnVoice = { id: "own-1", name: "My voice", madeWith: "pokka-mini", worksWith: ["pokka-mini"], recording: { name: "My voice", seconds: 8 }, usedBy: [], madeAt: 1 };
const offered: OfferedModel = { id: "pokka-mini", name: "Pokka Mini", languages: ["en"], onComputer: { downloadedAs: "pokka-mini", bytes: 162 * MB, state: { phase: "ready" }, copiesVoices: true } };
const WORK_CARD: OwnVoiceCard = { show: "work", work: "work-1" };
const RESULT_CARD: OwnVoiceCard = { show: "result", voice: "own-1", name: "My voice", forBot: NOVA };

let root: Root, bot: Bot, voices: OwnVoice[], work: OwnVoiceWork | null, kept: OwnVoiceWork | null, sent: { does: string; body?: unknown }[], toDownload: number, answers: Record<string, () => Response>, asked: string[], computer: string | null, callsSpeakWith: { list: string; canSpeak: boolean; model: string };

function WithNova(props: Parameters<typeof OwnVoiceMessage>[0]) {
  const { dispatch } = useStore();
  useEffect(() => dispatch({ type: "hydrate", bots: [bot], computerControl: {} }), [dispatch]);
  return createElement(OwnVoiceMessage, props);
}

const madeFrom = (recording: Recording | null, state: WorkState, more: Partial<OwnVoiceWork> = {}): OwnVoiceWork => ({
  id: "work-1", name: "My voice", model: "pokka-mini", askedBy: { botId: "nova", threadId: "thread-1" }, forBot: NOVA, recording, state,
  models: [{ id: "pokka-mini", name: "Pokka Mini", dictation: { state: "not-needed" }, missing: { bytes: toDownload, parts: toDownload ? [{ what: "model", name: "Pokka Mini", bytes: toDownload }] : [] }, ...(toDownload ? { insteadOf: "Kokoro" } : {}) }],
  ...more,
});
const ready = (recording: Recording): OwnVoiceWork => madeFrom(recording, { phase: "ready", voice: VOICE, part: { from: 3, to: 12 }, words: null, otherParts: [] });

beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  [voices, work, kept, sent, toDownload, answers, asked, computer] = [[], null, null, [], 0, {}, [], null];
  callsSpeakWith = { list: "pokka-mini", canSpeak: true, model: "Pokka Mini" };
  bot = { id: "nova", name: "Nova", threadId: "thread-1", color: "orange" } as Bot;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const { pathname, search } = new URL(String(input), "http://tako.test"), method = init?.method ?? "GET";
    asked.push(pathname + search);
    if (pathname.endsWith("/voice-sample")) return new Promise<Response>(() => {});
    if (method !== "GET") {
      const does = `${method} ${pathname}`;
      sent.push({ does, ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) } : {}) });
      return answers[does]?.() ?? Response.json(work ?? {});
    }
    if (pathname === "/api/voice/own") return Response.json({ voices, works: work ? [work] : [] });
    if (pathname === "/api/voice/own/own-1/work") return kept ? Response.json(kept) : Response.json({ error: "none" }, { status: 404 });
    if (pathname === "/api/voice/presets/in-use/voices") return Response.json({ inUse: { list: callsSpeakWith.list, speeds: { kind: "stops", stops: [1] }, voices: [], usual: null, own: { voices, canSpeak: callsSpeakWith.canSpeak, model: callsSpeakWith.model } } });
    if (pathname === "/api/voice/parts") return Response.json({ thinks: [], hears: [], speaks: [{ from: "local", hasKey: true, rest: "listed", recommended: offered, models: [offered] }] });
    return new Promise<Response>(() => {});
  }));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const settle = () => act(async () => { for (let turn = 0; turn < 14; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show(card: OwnVoiceCard): Promise<void> {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(StoreProvider, null, createElement(OtherDeviceContext, { value: computer === null ? null : { id: computer, name: "Studio", offline: false } },
    createElement(WithNova, { card, threadId: "thread-1", messageId: "message-1" })))));
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent ?? "").startsWith(name));
const press = async (name: string) => { await act(async () => button(name)!.click()); await settle(); };

describe("the card a bot puts in the chat to copy a voice", () => {
  it("offers a sentence to read, or a file, while there is no recording", async () => {
    work = madeFrom(null, { phase: "waiting-for-recording", sentence: SENTENCES_TO_READ.en[1]!, language: "en" });
    await show(WORK_CARD);
    expect(text()).toContain(SENTENCES_TO_READ.en[1]);
    expect([Boolean(button("Record")), Boolean(button("Choose a file")), Boolean(button("Make the voice"))]).toEqual([true, true, false]);
  });

  it("makes the voice only when the person presses the button that says the speaker agreed", async () => {
    work = madeFrom(READ, { phase: "waiting-for-yes" });
    await show(WORK_CARD);
    expect(text()).toContain("Only make it if this is your voice");
    expect(sent).toEqual([]);
    await press("Make the voice");
    expect(sent).toEqual([{ does: "POST /api/voice/own/works/work-1/make", body: { name: "My voice", model: "pokka-mini", speakerAgreed: true, keepRecording: true } }]);
  });

  it("says what is downloaded first and what calls will speak with", async () => {
    toDownload = 162 * MB;
    work = madeFrom(READ, { phase: "waiting-for-yes" });
    await show(WORK_CARD);
    expect(text()).toContain("Speaks on calls instead of Kokoro");
    expect(text()).toContain("162 MB");
    expect(button("Download and make it")).toBeDefined();
  });

  it("lets go of the microphone when the recording came from another screen", async () => {
    let isHeld = false;
    const node = { connect() {}, disconnect() {} };
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: async () => { isHeld = true; return { getTracks: () => [{ stop() { isHeld = false; } }] }; }, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } }));
    vi.stubGlobal("AudioContext", class { destination = {}; createMediaStreamSource = () => node; createScriptProcessor = () => node; resume = async () => {}; close = async () => {}; });
    work = madeFrom(null, { phase: "waiting-for-recording", sentence: SENTENCES_TO_READ.en[0]!, language: "en" });
    await show(WORK_CARD);
    await press("Record");
    expect(isHeld).toBe(true);
    work = madeFrom(FROM_A_FILE, { phase: "waiting-for-yes" });
    await act(async () => publishLiveFrame({ kind: "own-voices" }));
    await act(() => vi.waitFor(() => expect(text()).toContain("Holiday.m4a")));
    expect(isHeld).toBe(false);
  });

  it("goes back to the recording that is there", async () => {
    work = madeFrom(READ, { phase: "waiting-for-yes" });
    await show(WORK_CARD);
    await press("Record again");
    expect(button("Make the voice")).toBeUndefined();
    await press("Back");
    expect(button("Make the voice")).toBeDefined();
    expect(sent).toEqual([]);
  });

  it("names the bot the voice is for when it is another one", async () => {
    work = madeFrom(FROM_A_FILE, { phase: "waiting-for-yes" }, { forBot: BASIL });
    await show(WORK_CARD);
    expect(text()).toContain("Make a voice for Basil");
    expect(button("Record again")).toBeUndefined();
  });

  it("tries again after the copy failed", async () => {
    work = madeFrom(READ, { phase: "failed", why: "model" });
    await show(WORK_CARD);
    await press("Try again");
    expect(sent.map(({ does }) => does)).toEqual(["POST /api/voice/own/works/work-1/again"]);
  });

  it("still says how it ended when Tako has forgotten the recording", async () => {
    await show({ ...WORK_CARD, ended: { as: "cancelled", name: "My voice" } });
    expect(text()).toContain("Cancelled");
    expect(document.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("the card with the finished voice", () => {
  it("lets a read voice be recorded again and a voice from a file be made from another part", async () => {
    voices = [VOICE];
    kept = ready(READ);
    await show(RESULT_CARD);
    await press("Record again");
    expect(sent.map(({ does }) => does)).toEqual(["POST /api/threads/thread-1/own-voice/message-1/record-again"]);
    act(() => root.unmount());
    forgetAnswers();
    kept = ready(FROM_A_FILE);
    await show(RESULT_CARD);
    expect([Boolean(button("Record again")), Boolean(button("Try another take"))]).toEqual([false, true]);
  });

  it("stays in the window while the voice is made from another part, until it is there", async () => {
    voices = [VOICE];
    kept = ready(FROM_A_FILE);
    answers["POST /api/voice/own/works/work-1/again"] = () => Response.json(kept = work = madeFrom(FROM_A_FILE, { phase: "working", step: "making", done: 0.4 }));
    await show(RESULT_CARD);
    await press("Try another take");
    await press("Make it again");
    expect(document.querySelector("[role='dialog']")?.textContent).toContain("copying the voice");
  });

  it("gives the bot the voice, and gives the old one back", async () => {
    voices = [VOICE];
    kept = ready(READ);
    await show(RESULT_CARD);
    await press("Use for Nova");
    expect(sent).toEqual([{ does: "POST /api/threads/thread-1/own-voice/message-1/use", body: {} }]);
    act(() => root.unmount());
    forgetAnswers();
    bot = { ...bot, voices: { own: "own-1" } };
    sent = [];
    await show({ ...RESULT_CARD, used: { before: "alba" } } as OwnVoiceCard);
    expect(text()).toContain("In use");
    await press("Undo");
    expect(sent).toEqual([{ does: "POST /api/threads/thread-1/own-voice/message-1/use", body: { undo: true } }]);
  });

  it("says so when the bot got yet another voice in the meantime", async () => {
    voices = [VOICE];
    kept = ready(READ);
    bot = { ...bot, voices: { own: "own-1" } };
    answers["POST /api/threads/thread-1/own-voice/message-1/use"] = () => Response.json({ error: "changed", code: "changed-since" }, { status: 409 });
    await show({ ...RESULT_CARD, used: {} } as OwnVoiceCard);
    await press("Undo");
    expect(text()).toContain("It changed since, so it can't be undone here.");
  });

  it("asks the computer the bot lives on, where the voice is", async () => {
    computer = "studio";
    voices = [VOICE];
    kept = ready(FROM_A_FILE);
    await show(RESULT_CARD);
    await press("Try another take");
    await press("Make it again");
    const ofTheVoice = asked.filter((one) => one.startsWith("/api/voice/own"));
    expect(new Set(ofTheVoice.map((one) => one.split("?")[0]))).toEqual(new Set(["/api/voice/own", "/api/voice/own/own-1/work", "/api/voice/own/works/work-1/again"]));
    expect(ofTheVoice.filter((one) => !one.endsWith("?onDevice=studio"))).toEqual([]);
  });

  it("says so when calls on the computer the bot lives on speak with a model that can't use the voice", async () => {
    computer = "studio";
    voices = [VOICE];
    kept = ready(READ);
    bot = { ...bot, voices: { own: "own-1" } };
    callsSpeakWith = { list: "deepgram", canSpeak: false, model: "Deepgram" };
    await show({ ...RESULT_CARD, used: {} } as OwnVoiceCard);
    expect(text()).toContain("Deepgram can’t speak with “My voice”.");
    expect([Boolean(button("Change model")), text().includes("In use")]).toEqual([true, false]);
    expect(asked.filter((one) => one.startsWith("/api/voice/presets/in-use/voices"))).toEqual(["/api/voice/presets/in-use/voices?onDevice=studio"]);
  });

  it("says that the voice was deleted", async () => {
    await show(RESULT_CARD);
    expect(text()).toContain("This voice was deleted");
    expect(document.querySelectorAll("button")).toHaveLength(0);
  });
});
