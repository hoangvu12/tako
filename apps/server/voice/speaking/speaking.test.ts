import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { SpeakingId } from "../../../../packages/shared/voice-presets.ts";
import { ModelRefused } from "../contract.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startSpeakingStandIn, type SpeakingStandIn } from "../stand-in/speaking.ts";
import { VoiceGone, type Spoken } from "./contract.ts";
import { createSpeakingServices } from "./registry.ts";

const samples = (from: number, count: number) => Buffer.from(Int16Array.from({ length: count }, (_, at) => (from + at) * 7).buffer);
const SOUND = samples(0, 4_800);

let standIn: SpeakingStandIn;
beforeEach(async () => {
  standIn = await startSpeakingStandIn();
  standIn.sound = [SOUND.subarray(0, 4_800), SOUND.subarray(4_800, 7_200), SOUND.subarray(7_200)];
});
afterEach(() => standIn.stop());

const serviceNamed = (id: SpeakingId) => createSpeakingServices(standIn.env).find((one) => one.id === id)!;
const sentence = (more: Partial<Spoken> = {}): Spoken => ({ key: STAND_IN_KEYS.good, voice: "", speed: 1, language: "auto", text: "The build is green.", before: "", ...more });
const speak = (id: SpeakingId, more: Partial<Spoken> = {}, signal = AbortSignal.timeout(20_000)) => serviceNamed(id).speak(sentence(more), signal)[Symbol.asyncIterator]();

async function restOf(sound: AsyncIterator<Uint8Array>): Promise<Uint8Array[]> {
  const pieces: Uint8Array[] = [];
  for (let next = await sound.next(); !next.done; next = await sound.next()) pieces.push(next.value);
  return pieces;
}

const refusalOf = (sound: AsyncIterator<Uint8Array>): Promise<unknown> => restOf(sound).then(() => null, (error: unknown) => error);

const WAYS: ReadonlyArray<[id: SpeakingId, model: string]> = [
  ["elevenlabs", "eleven_v4_turbo"],
  ["elevenlabs", "eleven_v4"],
  ["elevenlabs", "eleven_v3_conversational"],
  ["elevenlabs", "eleven_flash_v2_5"],
  ["deepgram", "flux"],
  ["openai", "gpt-realtime-2.1-mini"],
  ["gemini", "gemini-3.8-flash-lite-tts"],
  ["gemini", "gemini-3.8-flash-tts"],
  ["xai", "text-to-speech"],
];
const WAYS_THAT_NAME_A_MODEL = WAYS.filter(([id]) => id !== "xai");

describe.each(WAYS)("speaking through %s with %s", (id, model) => {
  it("hands over exactly the sound that was sent", async () => {
    expect(Buffer.concat(await restOf(speak(id, { model }))).equals(SOUND)).toBe(true);
    await expect.poll(() => standIn.open).toBe(0);
  });

  it("gives whole samples when the pieces are cut in the middle of one", async () => {
    standIn.sound = [SOUND.subarray(0, 1), SOUND.subarray(1, 1_002), SOUND.subarray(1_002, 1_005), SOUND.subarray(1_005)];
    const pieces = await restOf(speak(id, { model }));
    expect(pieces.every(({ length }) => length > 0 && length % 2 === 0)).toBe(true);
    expect(Buffer.concat(pieces).equals(SOUND)).toBe(true);
  });

  it("hands over the first sound while the rest is not made yet", async () => {
    let letGo = () => {};
    standIn.holdsTheRest = new Promise((resolve) => { letGo = resolve; });
    const sound = speak(id, { model }), first = await sound.next();
    expect(first.done).toBe(false);
    expect(standIn.piecesSent).toBe(1);
    letGo();
    expect(Buffer.concat([first.value as Uint8Array, ...await restOf(sound)]).equals(SOUND)).toBe(true);
  });

  it("ends the request and gives no more sound when it is stopped", async () => {
    standIn.holdsTheRest = new Promise(() => {});
    const stop = new AbortController(), sound = speak(id, { model }, stop.signal);
    await sound.next();
    const waiting = sound.next();
    stop.abort();
    expect((await waiting).done).toBe(true);
    await expect.poll(() => standIn.open).toBe(0);
    expect(standIn.piecesSent).toBe(1);
  });

  it("ends the request when the listener leaves, and asks for nothing when it was stopped before", async () => {
    standIn.holdsTheRest = new Promise(() => {});
    const sound = speak(id, { model });
    await sound.next();
    await sound.return!();
    await expect.poll(() => standIn.open).toBe(0);
    expect(await restOf(speak(id, { model }, AbortSignal.abort()))).toEqual([]);
    expect(standIn.asked).toHaveLength(1);
  });

  it("tells a wrong key, an empty account and a dropped line apart", async () => {
    expect(await refusalOf(speak(id, { model, key: "wrong" }))).toMatchObject({ name: "CallRefused", why: "refused" });
    expect(await refusalOf(speak(id, { model, key: STAND_IN_KEYS.empty }))).toMatchObject({ name: "CallRefused", why: "allowance" });
    standIn.dropsAfterFirstPiece = true;
    expect(await refusalOf(speak(id, { model }))).toMatchObject({ name: "CallRefused", why: "network" });
  });
});

it.each(WAYS_THAT_NAME_A_MODEL)("says which model %s refused when it is %s", async (id, model) => {
  standIn.listedButRefused.add(model);
  const refusal = await refusalOf(speak(id, { model }));
  expect(refusal).toBeInstanceOf(ModelRefused);
  expect((refusal as ModelRefused).model).toMatchObject({ service: id, use: "voice", id: model });
});

describe.each([...new Set(WAYS.map(([id]) => id))])("%s as a voice", (id) => {
  it("lists its voices and tells whether a key works", async () => {
    const service = serviceNamed(id), signal = AbortSignal.timeout(20_000);
    const voices = await service.voices(STAND_IN_KEYS.good, signal, undefined);
    expect(voices.length).toBeGreaterThan(1);
    expect(await service.checkKey(STAND_IN_KEYS.good, signal)).toEqual({ ok: true });
    expect(await service.checkKey("wrong", signal)).toMatchObject({ ok: false, reason: "refused" });
  });

  it("speaks with its recommended model when the picked one is no longer offered", async () => {
    await restOf(speak(id, { model: "gone-model" }));
    await restOf(speak(id));
    expect(standIn.asked[0]).toEqual(standIn.asked[1]);
  });
});

describe("what ElevenLabs is asked for", () => {
  it.each([["eleven_flash_v2_5", false], ["eleven_v4_turbo", true], [undefined, true]] as const)("holds a call in Thai only with a model that speaks it: %s", (model, speaksThai) => {
    expect(serviceNamed("elevenlabs").languages!(model, STAND_IN_KEYS.good).includes("th")).toBe(speaksThai);
  });

  it("speaks with the account's first voice until one is picked", async () => {
    await restOf(speak("elevenlabs"));
    await restOf(speak("elevenlabs", { voice: "adam", language: "de" }));
    expect(standIn.asked).toEqual([
      { model_id: "eleven_v4_turbo", text: "The build is green.", voice: "rachel" },
      { model_id: "eleven_v4_turbo", text: "The build is green.", voice: "adam", language_code: "de" },
    ]);
  });

  it("gives Flash the speed, within what it takes, and what was said just before", async () => {
    const flash = { model: "eleven_flash_v2_5", voice: "adam" };
    await restOf(speak("elevenlabs", { ...flash, speed: 3, language: "pt-BR", before: "Good news." }));
    await restOf(speak("elevenlabs", { ...flash, speed: "normal" }));
    expect(standIn.asked).toEqual([
      { voice: "adam", text: "The build is green.", model_id: "eleven_flash_v2_5", language_code: "pt", previous_text: "Good news.", voice_settings: { speed: 1.2 } },
      { voice: "adam", text: "The build is green.", model_id: "eleven_flash_v2_5" },
    ]);
  });

  it("goes on with the account's next voice when its first one is gone, and asks for the gone one no more", async () => {
    for (const model of ["eleven_v4_turbo", "eleven_flash_v2_5"]) {
      const service = serviceNamed("elevenlabs"), all = standIn.elevenLabsVoices;
      const say = () => restOf(service.speak(sentence({ model }), AbortSignal.timeout(20_000))[Symbol.asyncIterator]());
      await say();
      standIn.elevenLabsVoices = all.slice(1);
      expect(Buffer.concat(await say()).equals(SOUND)).toBe(true);
      standIn.elevenLabsVoices = all;
      await say();
      expect(standIn.asked.splice(0).map(({ voice }) => voice)).toEqual(["rachel", "adam", "adam"]);
    }
  });

  it("names the language only to a model that speaks it", async () => {
    for (const model of ["eleven_v4_turbo", "eleven_v4", "eleven_v3_conversational", "eleven_flash_v2_5"]) await restOf(speak("elevenlabs", { model, language: "he" }));
    expect(standIn.asked.map(({ language_code: code }) => code)).toEqual(["he", "he", "he", undefined]);
  });

  it("does not take too many requests at once for an empty account, also while it looks for a voice", async () => {
    standIn.tooManyAtOnce = true;
    expect(await refusalOf(speak("elevenlabs"))).toMatchObject({ name: "CallRefused", why: "service" });
    expect(await refusalOf(speak("elevenlabs", { voice: "adam", model: "eleven_flash_v2_5" }))).toMatchObject({ name: "CallRefused", why: "service" });
    await expect(serviceNamed("elevenlabs").voices(STAND_IN_KEYS.good, AbortSignal.timeout(20_000), undefined)).rejects.toMatchObject({ name: "CallRefused", why: "service" });
  });

  it.each(["eleven_v4_turbo", "eleven_flash_v2_5"])("says that the picked voice is gone, with %s", async (model) => {
    expect(await refusalOf(speak("elevenlabs", { model, voice: "expired" }))).toBeInstanceOf(VoiceGone);
  });
});

describe.each(["deepgram", "gemini"] as const)("a long text through %s", (id) => {
  it.each([
    ["sentences", "The build is green. ".repeat(150).trim(), /^The build.*\.$/, " "],
    ["words", "green ".repeat(500).trim(), /^green.*green$/, " "],
    ["letters without a space", "👩‍👩‍👧".repeat(500), /^(👩‍👩‍👧)+$/u, ""],
  ])("speaks a text longer than one request takes in order, cut between %s", async (_between, text, whole, joint) => {
    const sound = Buffer.concat(await restOf(speak(id, { text }))), parts = standIn.asked.map((asked) => String(asked.text));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => whole.test(part))).toBe(true);
    expect(parts.join(joint)).toBe(text);
    expect(sound.equals(Buffer.concat(parts.map(() => SOUND)))).toBe(true);
  });

  it("asks for no further part of a long text once it is stopped", async () => {
    standIn.holdsTheRest = new Promise(() => {});
    const stop = new AbortController(), sound = speak(id, { text: "The build is green. ".repeat(150) }, stop.signal);
    await sound.next();
    stop.abort();
    expect((await sound.next()).done).toBe(true);
    await expect.poll(() => standIn.open).toBe(0);
    expect(standIn.asked).toHaveLength(1);
  });
});

describe("what Deepgram is asked for", () => {
  it("speaks with the picked voice, or with one that knows the language, at a speed that voice takes", async () => {
    await restOf(speak("deepgram", { voice: "flux-sienna-en", speed: 1.4 }));
    await restOf(speak("deepgram", { voice: "flux-sienna-en", language: "vi", speed: 1.4 }));
    await restOf(speak("deepgram", { speed: "slower" }));
    expect(standIn.asked).toEqual([
      { model: "flux-sienna-en", speed: 1.4, text: "The build is green." },
      { model: "flux-hoa-vi", speed: 1.15, text: "The build is green." },
      { model: "flux-alexis-en", speed: 0.85, text: "The build is green." },
    ]);
  });

  it("has a voice for Urdu", async () => {
    await restOf(speak("deepgram", { language: "ur" }));
    expect(standIn.asked).toMatchObject([{ model: "flux-ambreen-ur" }]);
  });

  it("refuses a language it has no voice for, before anything is asked", async () => {
    expect(await refusalOf(speak("deepgram", { language: "th" }))).toMatchObject({ name: "CallRefused", language: "th" });
    expect(standIn.asked).toEqual([]);
  });
});

describe("what OpenAI is asked for", () => {
  it("reads the sentence with a voice Realtime has, at the asked speed, and is told nothing but how to read", async () => {
    await restOf(speak("openai", { voice: "cedar", speed: "faster", before: "Good news." }));
    await restOf(speak("openai", { voice: "gleam" }));
    expect(standIn.asked[0]!.instructions).toBe(standIn.asked[1]!.instructions);
    expect(standIn.asked).toMatchObject([
      { voice: "cedar", speed: 1.15, text: "The build is green." },
      { voice: "marin", speed: 1, text: "The build is green." },
    ]);
  });

  it("takes a key that may use only one of its models, and not one that may use none", async () => {
    const check = () => serviceNamed("openai").checkKey(STAND_IN_KEYS.good, AbortSignal.timeout(20_000));
    standIn.openAiModels = ["gpt-6.3", "gpt-realtime-2.1"];
    expect(await check()).toEqual({ ok: true });
    standIn.openAiModels = ["gpt-6.3"];
    expect(await check()).toEqual({ ok: false, reason: "no-access" });
  });

  it("names the refused model also when OpenAI turns the connection down for it", async () => {
    standIn.undocumentedOpenAiModelRefusal = "when-connecting";
    standIn.listedButRefused.add("gpt-realtime-2.1");
    expect(await refusalOf(speak("openai", { model: "gpt-realtime-2.1" }))).toMatchObject({ why: "service", model: { id: "gpt-realtime-2.1" } });
  });

  it("does not take a reply that failed half-way for a whole one", async () => {
    standIn.openAiFailsAfterSoundWith = "credit_balance_exhausted";
    expect(await refusalOf(speak("openai"))).toMatchObject({ name: "CallRefused", why: "allowance" });
    standIn.openAiFailsAfterSoundWith = "server_error";
    expect(await refusalOf(speak("openai"))).toMatchObject({ name: "CallRefused", why: "service" });
  });
});

describe("what Gemini is asked for", () => {
  it("speaks with the picked voice, or its first one, is told the pace in words, and asks Google not to store the request", async () => {
    await restOf(speak("gemini", { voice: "Kore", speed: 1.2 }));
    await restOf(speak("gemini", { speed: "slower" }));
    await restOf(speak("gemini", { voice: "gone", speed: "normal", before: "Good news." }));
    const same = { model: "gemini-3.8-flash-lite-tts", store: false, text: "The build is green." };
    expect(standIn.asked).toEqual([
      { ...same, voice: "Kore", style: "speaking rapidly" },
      { ...same, voice: "Zephyr", style: "speaking slowly" },
      { ...same, voice: "Zephyr", style: undefined },
    ]);
  });

  it.each([
    [400, { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key." }, "refused"],
    [400, { code: "invalid_request", message: "No." }, "service"],
    [400, { code: "failed_precondition", message: "Billing is disabled for this project." }, "allowance"],
    [400, { code: "failed_precondition", message: "User location is not supported." }, "service"],
    [403, { code: "permission_denied", message: "No." }, "refused"],
    [404, { code: "not_found", message: "No." }, "service"],
    [429, { code: "quota_exceeded", message: "No." }, "allowance"],
    [429, { code: "rate_limit_exceeded", message: "No." }, "service"],
    [503, { code: "service_unavailable", message: "No." }, "service"],
  ])("tells what a refusal with HTTP %i and %o means", async (status, error, why) => {
    standIn.geminiRefusesWith = { status, error };
    const refusal = await refusalOf(speak("gemini"));
    expect(refusal).toMatchObject({ name: "CallRefused", why });
    expect(refusal).not.toBeInstanceOf(ModelRefused);
  });

  it("names the model that Google refuses once the sound has begun", async () => {
    standIn.geminiEndsWith = { event_type: "error", error: { code: "model_not_found", message: "No." } };
    expect(await refusalOf(speak("gemini"))).toMatchObject({ model: { service: "gemini", id: "gemini-3.8-flash-lite-tts" } });
  });

  it("checks a key against the model that speaks", async () => {
    standIn.listedButRefused.add("gemini-3.8-flash-lite-tts");
    expect(await serviceNamed("gemini").checkKey(STAND_IN_KEYS.good, AbortSignal.timeout(20_000))).toMatchObject({ ok: false, reason: "no-access" });
  });

  it.each([
    [{ event_type: "error", error: { code: "quota_exceeded", message: "No." } }, "allowance"],
    [{ event_type: "error", error: { code: "api_error", message: "No." } }, "service"],
    [{ event_type: "interaction.completed", interaction: { status: "incomplete" } }, "service"],
    [{ event_type: "interaction.status_update", status: "in_progress" }, "service"],
  ])("does not take a sound that ends with %o for a whole one", async (end, why) => {
    standIn.geminiEndsWith = end;
    expect(await refusalOf(speak("gemini"))).toMatchObject({ name: "CallRefused", why });
  });
});

describe("what Grok is asked for", () => {
  it("speaks with the picked voice, or its first one, at a speed it takes, and is told a language only when it has a code for it", async () => {
    await restOf(speak("xai", { voice: "ara", speed: 3, language: "pt-BR" }));
    await restOf(speak("xai", { speed: "slower", language: "th", before: "Good news." }));
    expect(standIn.asked).toEqual([
      { voice: "ara", language: "pt-BR", speed: 1.5, text: "The build is green." },
      { voice: "eve", language: "auto", speed: 0.85, text: "The build is green." },
    ]);
  });

  it.each([400, 404])("says that the picked voice is gone when Grok answers %i and no longer lists it", async (status) => {
    standIn.grokAnswersGoneVoiceWith = status;
    expect(await refusalOf(speak("xai", { voice: "deleted1" }))).toBeInstanceOf(VoiceGone);
  });

  it("speaks a text longer than one message takes as one", async () => {
    const text = "👩‍👩‍👧".repeat(20_000);
    expect(Buffer.concat(await restOf(speak("xai", { text }))).equals(SOUND)).toBe(true);
    expect(standIn.asked).toMatchObject([{ text }]);
  });

  it("tells a wrong key from another refusal when Grok answers 400 to both", async () => {
    standIn.grokRefusesConnectionWith = 400;
    expect(await refusalOf(speak("xai", { voice: "ara" }))).toMatchObject({ name: "CallRefused", why: "service" });
    standIn.answersWrongKeyWith = 400;
    expect(await refusalOf(speak("xai", { key: "wrong" }))).toMatchObject({ name: "CallRefused", why: "refused" });
  });

  it("does not take too many requests at once for an empty account", async () => {
    standIn.grokRefusesConnectionWith = 429;
    expect(await refusalOf(speak("xai"))).toMatchObject({ name: "CallRefused", why: "service" });
  });

  it("does not take a sound that failed half-way for a whole one", async () => {
    standIn.grokFailsAfterSound = true;
    expect(await refusalOf(speak("xai"))).toMatchObject({ name: "CallRefused", why: "service" });
  });
});
