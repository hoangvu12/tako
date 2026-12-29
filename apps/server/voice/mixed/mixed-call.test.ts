import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { CallRefused, type PauseStep, type ServiceEvent } from "../contract.ts";
import type { DictationService, OpenDictation } from "../dictation/contract.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { nothingStarted, SAY_NOTHING } from "../job-tools.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { msOf, soundOf, speakerStandIn, thinkerStandIn, type Step } from "../stand-in/parts.ts";
import { ReplyFailed } from "../thinking/contract.ts";
import "../../server-line-packs.ts";
import { openMixedCall } from "./mixed-call.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";

const THREE = ["I am doing very well today.", "The sun is out over here.", "How has your own day been?"];
const CANNOT_ANSWER = "Sorry, I couldn't answer just now.";
const FIRST_SOUND_MS = 300;
const PIECE_MS = 100;
const NOISE = 2_000, BACKGROUND_VOICE = 1_200;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let hearing: DictationStandIn;
const stops: Array<() => Promise<unknown> | void> = [];
beforeEach(async () => {
  hearing = await startDictationStandIn();
  stops.push(() => hearing.stop());
});
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

async function call(hears: "deepgram" | "groq", script: Step[][], {
  firstTextMs = 0, closesInMs = 0, keys = { hears: STAND_IN_KEYS.good as string }, language = "en", likely = [] as string[], pause = "eager" as PauseStep, hearsWith = undefined as DictationService | undefined,
  thinker = thinkerStandIn({ firstTextMs, closesInMs }), speaker = speakerStandIn({ firstSoundMs: FIRST_SOUND_MS }),
} = {}) {
  thinker.script = script;
  const service = hearsWith ?? createDictationServices({
    ownServer: () => ({ url: "", model: "" }), env: { TAKO_DICTATION_API: hearing.url }, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } },
  }).find(({ id }) => id === hears)!;
  const events: Array<ServiceEvent & { at: number }> = [];
  const line = await openMixedCall(
    { hears: { service, get key() { return keys.hears; } }, thinks: thinker, speaks: { service: speaker, key: "speaking-key", model: "stand-in-voice" } },
    { voice: "ada", speed: 1, language, likely, instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [{ who: "bot", text: "Done: two fixes." }], pause, words: [] },
    (event) => events.push({ ...event, at: performance.now() }), AbortSignal.timeout(20_000),
  );
  stops.push(() => line.close());
  const of = <T extends ServiceEvent["type"]>(type: T) => events.filter((event): event is Extract<ServiceEvent, { type: T }> & { at: number } => event.type === type);
  const microphone = (level: number, ms: number) => {
    for (let sent = 0; sent < ms; sent += PIECE_MS) line.sound(new Uint8Array(Int16Array.from({ length: PIECE_MS * 16 }, (_, at) => Math.sin(at / 8) * level).buffer));
  };
  const startsTalking = (words: string) => { hearing.script.push(words); microphone(9_000, 600); };
  const isQuiet = (ms = 600) => microphone(0, ms);
  const hums = (level: number) => {
    const humming = setInterval(() => microphone(level, PIECE_MS), PIECE_MS);
    stops.push(() => clearInterval(humming));
    return () => clearInterval(humming);
  };
  return {
    line, thinker, speaker, events, of, startsTalking, isQuiet, hums, microphone,
    says: (words: string) => { startsTalking(words); isQuiet(); },
    talk: () => events.flatMap((event) => (event.type === "person-words" || event.type === "voice-words") && event.final ? [`${event.type === "person-words" ? "person" : "voice"}: ${event.text}`] : []),
    handedOver: () => speaker.asked.map(({ text }) => text),
    heardSound: () => Buffer.concat(of("sound").map(({ pcm }) => pcm)),
    sees: <T>(look: () => T) => expect.poll(look, { timeout: 10_000, interval: 10 }),
  };
}

describe.each(["deepgram", "groq"] as const)("a call that hears through %s, thinks and speaks elsewhere", (hears) => {
  it("answers a short question with three sentences in order and without a gap", async () => {
    const { says, sees, talk, of, events, heardSound, thinker, speaker } = await call(hears, [[THREE.join(" ")]]);
    says("how are you");
    await sees(() => of("voice-stopped")).toHaveLength(1);
    expect(talk()).toEqual(["person: how are you", `voice: ${THREE.join(" ")}`]);
    expect(events.map(({ type }) => type).filter((type, nth, all) => type !== all[nth - 1] && !type.endsWith("-words"))).toEqual(["open", "person-started", "person-stopped", ...Array(3).fill("sound"), "voice-stopped"]);
    expect(heardSound()).toEqual(Buffer.concat(THREE.map((text, nth) => soundOf(nth + 1, msOf(text)))));
    expect(speaker.asked).toEqual(THREE.map((text, nth) => ({ key: "speaking-key", model: "stand-in-voice", voice: "ada", speed: 1, language: "en", text, before: THREE.slice(0, nth).join(" ") })));
    let playsUntil = 0, longestGap = 0;
    for (const { at, pcm } of of("sound")) {
      if (playsUntil) longestGap = Math.max(longestGap, at - playsUntil);
      playsUntil = Math.max(playsUntil, at) + pcm.length / 48;
    }
    expect(longestGap).toBeLessThan(FIRST_SOUND_MS);
    expect(thinker.asked).toEqual(["how are you"]);
    expect(thinker.opened!.instructions).toContain("You are Ada.");
    expect(thinker.opened!.instructions).toContain("Done: two fixes.");
    expect(thinker.opened!.tools.map(({ name }) => name)).toContain("delegate");
  });

  it("goes silent at once when talked over in the second sentence, and answers what was said instead", async () => {
    const { line, startsTalking, isQuiet, says, sees, talk, of, events, speaker, thinker } = await call(hears, [[THREE.join(" ")], ["All right."]]);
    says("how are you");
    await sees(() => speaker.asked.map(({ text }) => text)).toEqual(THREE);
    const { turnId } = of("voice-words").at(-1)!;
    startsTalking("stop");
    await sees(() => of("cut-off")).toHaveLength(1);
    const cut = events.findIndex(({ type }) => type === "cut-off");
    expect(events[cut]).toMatchObject({ type: "cut-off", turnId });
    line.heard(turnId, 1_000, "I am doing very well");
    isQuiet();
    await sees(talk).toEqual(["person: how are you", "person: stop", "voice: All right."]);
    expect(events.slice(cut).filter((event) => event.type === "sound" && event.turnId === turnId)).toEqual([]);
    expect(speaker.stopped).toEqual([THREE[2]]);
    expect(thinker.asked[1]).toContain('heard only: "I am doing very well"');
    expect(thinker.asked[1]!.endsWith("stop")).toBe(true);
  });

  it("hands a job over, and tells its result once it has finished talking", async () => {
    const { line, says, sees, talk, of, thinker, handedOver } = await call(hears, [["Comparing them now.", { call: "delegate", args: { request: "Compare three laptops" } }, "It is under way."], ["The Falcon is the lightest."]]);
    says("compare the three laptops");
    await sees(() => of("job")).toMatchObject([{ jobId: "call_1", writtenTask: "Compare three laptops" }]);
    line.took("call_1", "new-work");
    line.say({ resultId: "r1", jobId: "call_1", kind: "result", full: "Falcon: 900 g.", gist: "", when: "at-a-pause" });
    await sees(talk).toEqual(["person: compare the three laptops", "voice: Comparing them now.", "voice: The Falcon is the lightest."]);
    expect(thinker.toolAnswers).toEqual([expect.stringContaining("It is under way")]);
    expect(thinker.asked).toHaveLength(2);
    expect(thinker.asked[1]).toContain("Falcon: 900 g.");
    expect(handedOver()).toEqual(["Comparing them now.", "The Falcon is the lightest."]);
    expect(of("told")).toMatchObject([{ turnId: of("voice-words").at(-1)!.turnId, resultIds: ["r1"] }]);
    expect(of("cut-off")).toEqual([]);
  });

  it("says a sentence while a look-up still runs, once", async () => {
    const { line, says, sees, of, thinker, handedOver } = await call(hears, [[{ call: "look_in_earlier_calls", args: { say: "Let me look.", words: "boat" } }, { call: "check_on_work", args: { say: "One moment." } }, "It leaves at eight."]]);
    says("when does the boat leave");
    await sees(() => of("sound").length > 0).toBe(true);
    expect(handedOver()).toEqual(["Let me look."]);
    expect(thinker.toolAnswers).toEqual([]);
    expect(of("look-up")[0]).toMatchObject({ args: { words: "boat" } });
    expect(of("look-up")[0]!.args).not.toHaveProperty("say");
    line.answerCalled("call_1", "The boat leaves at eight.", "speak");
    await sees(() => of("look-up")).toHaveLength(2);
    line.answerCalled("call_2", "Nothing runs.", "speak");
    await sees(handedOver).toEqual(["Let me look.", "It leaves at eight."]);
  });

  it("says nothing before the answer when the sentence for a look-up is empty", async () => {
    const { line, says, sees, of, handedOver } = await call(hears, [[{ call: "check_on_work", args: { say: "" } }, "It is still running."]]);
    says("is it done yet");
    await sees(() => of("look-up")).toMatchObject([{ lookUpId: "call_1", name: "check_on_work" }]);
    expect(of("look-up")[0]!.args).toEqual({});
    line.answerCalled("call_1", "Work is going on.", "speak");
    await sees(handedOver).toEqual(["It is still running."]);
  });

  it("talks from the answer to a look-up, and stays silent after an answer that wants no reply", async () => {
    const { line, says, sees, talk, of, thinker, speaker } = await call(hears, [[{ call: "check_on_work" }, "It is still running."], [{ call: "delegate", args: { request: "Look again" } }, "I am on it."]]);
    says("is it done yet");
    await sees(() => of("look-up")).toMatchObject([{ lookUpId: "call_1" }]);
    line.answerCalled("call_1", "Work is going on.", "speak");
    await sees(talk).toEqual(["person: is it done yet", "voice: It is still running."]);
    expect(thinker.toolAnswers).toEqual(["Work is going on."]);
    says("hm");
    await sees(() => of("job")).toHaveLength(1);
    line.answerCalled("call_2", nothingStarted("Work is going on."), "stay-silent");
    await sees(() => thinker.toolAnswers).toHaveLength(2);
    await sees(() => thinker.thinking).toBe(0);
    await wait(FIRST_SOUND_MS * 2);
    expect(speaker.asked.map(({ text }) => text)).toEqual(["It is still running."]);
  });

  it("lets no cough stop an answer, neither before its first sound nor while it is spoken", async () => {
    const { says, sees, talk, of, thinker, microphone, isQuiet } = await call(hears, [[THREE.join(" ")]], { firstTextMs: 400 });
    const coughs = () => { hearing.script.push(""); microphone(9_000, 300); isQuiet(); };
    says("how are you");
    await sees(() => thinker.thinking).toBe(1);
    coughs();
    await sees(() => of("sound").length).toBeGreaterThan(0);
    coughs();
    await sees(talk).toEqual(["person: how are you", `voice: ${THREE.join(" ")}`]);
    expect(of("person-started")).toHaveLength(1);
    expect(of("cut-off")).toEqual([]);
    expect(thinker.asked).toHaveLength(1);
  });

  it("answers while a steady noise goes on, and once the room is known starts no turn for it", async () => {
    const { line, startsTalking, hums, sees, talk, of, thinker, handedOver } = await call(hears, [["Very well."], ["The Falcon is the lightest."]]);
    startsTalking("how are you");
    hums(NOISE);
    await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
    line.say({ kind: "result", full: "Falcon: 900 g.", gist: "", when: "at-a-pause" });
    await sees(talk).toEqual(["person: how are you", "voice: Very well.", "voice: The Falcon is the lightest."]);
    expect(thinker.asked.at(-1)).toContain("Falcon: 900 g.");
    expect(handedOver()).toEqual(["Very well.", "The Falcon is the lightest."]);
    expect(of("person-started")).toHaveLength(1);
    expect(of("cut-off")).toEqual([]);
  });

  it("takes no softer voice in the background for the person", async () => {
    const { says, hums, sees, talk, of } = await call(hears, [[THREE.join(" ")]]);
    says("how are you");
    await sees(() => of("sound").length).toBeGreaterThan(0);
    hearing.script.push("somebody else");
    const stops = hums(BACKGROUND_VOICE);
    await sees(talk).toEqual(["person: how are you", `voice: ${THREE.join(" ")}`]);
    await wait(1_000);
    stops();
    expect(of("person-started")).toHaveLength(1);
    expect(hearing.script).toEqual(["somebody else"]);
  });

  it("starts to speak an answer of one sentence before the reply is complete", async () => {
    const { says, sees, of, thinker } = await call(hears, [["I am very well.", { waitsMs: 2_000 }]]);
    says("how are you");
    await sees(() => of("sound").length).toBeGreaterThan(0);
    expect(thinker.thinking).toBe(1);
  });

  it("calls nothing more and stays silent once a hand-over was refused, and answers the next question", async () => {
    const { line, says, sees, talk, of, thinker } = await call(hears, [[{ call: "delegate" }, { call: "check_on_work" }, "On it."], ["Very well."]]);
    says("hm");
    await sees(() => of("job")).toHaveLength(1);
    line.answerCalled("call_1", nothingStarted("Work is going on."), "stay-silent");
    await sees(() => thinker.thinking).toBe(0);
    says("how are you");
    await sees(talk).toEqual(["person: hm", "person: how are you", "voice: Very well."]);
    expect(of("look-up")).toEqual([]);
  });

  it("says the goodbye without waiting for more of the reply that hung up", async () => {
    const { line, says, sees, talk, of } = await call(hears, [[{ call: "end_call" }, { waitsMs: 5_000 }], ["Goodbye."]]);
    says("please hang up");
    await sees(() => of("hang-up-asked")).toHaveLength(1);
    line.say({ kind: "line", full: "Goodbye.", gist: "", when: "at-a-pause" });
    await expect.poll(talk, { timeout: 2_000, interval: 10 }).toEqual(["person: please hang up", "voice: Goodbye."]);
  });

  it("tells the model which part of its answer was cut before it could be heard", async () => {
    const { says, sees, talk, thinker, speaker } = await call(hears, [["The Falcon is the lightest."], ["Waiting."]]);
    says("which one");
    await sees(() => speaker.asked).toHaveLength(1);
    says("hold on a second");
    await sees(talk).toContain("voice: Waiting.");
    expect(thinker.asked[1]).toContain('heard nothing of this part: "The Falcon is the lightest."');
  });

  it("answers once when the person goes on after a pause that was too long", async () => {
    const { says, sees, talk, thinker, speaker } = await call(hears, [["Which one?"], ["Two laptops, then."]], { firstTextMs: 400 });
    says("compare the laptops");
    await sees(() => thinker.thinking).toBe(1);
    says("but only two of them");
    await sees(talk).toEqual(["person: compare the laptops", "person: but only two of them", "voice: Two laptops, then."]);
    expect(speaker.asked).toHaveLength(1);
  });

  it("takes both halves for one turn when the person goes on before the first was understood", async () => {
    const { says, sees, talk, thinker } = await call(hears, [["Two laptops, then."]]);
    says("compare the laptops");
    says("but only two of them");
    await sees(talk).toEqual(["person: compare the laptops but only two of them", "voice: Two laptops, then."]);
    expect(thinker.asked).toEqual(["compare the laptops but only two of them"]);
  });

  it("says that it could not answer when the thinker fails, and closes with the reason when it fails again on the next question", async () => {
    const { says, sees, talk, of, thinker } = await call(hears, []);
    thinker.failsWith = new Error("The AI is overloaded.");
    says("how are you");
    await sees(talk).toEqual(["person: how are you", `voice: ${CANNOT_ANSWER}`]);
    expect(of("closed")).toEqual([]);
    says("are you there");
    await sees(() => of("closed")).toMatchObject([{ why: "service", detail: "the thinker failed: The AI is overloaded.", failedThinker: {} }]);
  });

  it("leaves nothing open and says nothing more after it was closed", async () => {
    const { line, says, startsTalking, sees, of, events, thinker, speaker } = await call(hears, [[THREE.join(" ")]]);
    says("how are you");
    await sees(() => of("sound").length).toBeGreaterThan(0);
    startsTalking("wait");
    line.close();
    expect(events.at(-1)).toMatchObject({ type: "closed", why: "done" });
    const told = events.length;
    line.note("too late");
    line.say({ kind: "line", full: "Too late.", gist: "", when: "now" });
    says("too late");
    await sees(() => [hearing.open, thinker.thinking, speaker.speaking]).toEqual([0, 0, 0]);
    await wait(FIRST_SOUND_MS * 2);
    expect(thinker.isClosed).toBe(true);
    expect(events).toHaveLength(told);
    expect(thinker.asked).toHaveLength(1);
  });
});

it("has closed only once the thinker has, however often it is asked to close", async () => {
  const { line, of, thinker } = await call("groq", [], { closesInMs: 200 });
  void line.close();
  expect(of("closed")).toMatchObject([{ why: "done" }]);
  expect(thinker.isClosed).toBe(false);
  await line.close();
  expect(thinker.isClosed).toBe(true);
  expect(of("closed")).toHaveLength(1);
});

it("says that it could not answer when the thinker says nothing for thirty seconds, and ends the call when that happens again", async () => {
  const { line, of, talk, sees } = await call("groq", [[{ waitsMs: 60_000 }], [{ waitsMs: 60_000 }]]);
  vi.useFakeTimers();
  stops.push(() => { vi.useRealTimers(); });
  line.say({ kind: "line", full: "Hello.", gist: "", when: "now" });
  await vi.advanceTimersByTimeAsync(29_999);
  expect(talk()).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  vi.useRealTimers();
  await sees(talk).toEqual([`voice: ${CANNOT_ANSWER}`]);
  vi.useFakeTimers();
  line.say({ kind: "line", full: "Hello.", gist: "", when: "now" });
  await vi.advanceTimersByTimeAsync(29_999);
  expect(of("closed")).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect(of("closed")).toMatchObject([{ why: "service", failedThinker: {} }]);
});

it("names no language to the speaker when the person's is Automatic, whatever languages are likely", async () => {
  const { says, sees, speaker } = await call("groq", [["Very well."]], { language: "auto", likely: ["vi"] });
  says("how are you");
  await sees(() => speaker.asked.map(({ language }) => language)).toEqual(["auto"]);
});

it("closes with the hearing service's own reason when it refuses a sentence, and its line closes after the thinker's", async () => {
  const keys = { hears: STAND_IN_KEYS.good as string }, { line, says, sees, of, thinker } = await call("groq", [], { keys, closesInMs: 200 });
  keys.hears = STAND_IN_KEYS.empty;
  says("how are you");
  await sees(() => of("closed")).toMatchObject([{ why: "allowance", failedService: "groq" }]);
  expect(thinker.isClosed).toBe(false);
  await line.close();
  expect(thinker.isClosed).toBe(true);
});

it.each(["deepgram", "groq"] as const)("does not open when %s refuses the key, and says whose key it is", async (hears) => {
  await expect(call(hears, [], { keys: { hears: STAND_IN_KEYS.empty } })).rejects.toMatchObject({ why: "allowance", because: { failedService: hears } });
});

it.each([["refused", "refused"], ["no-access", "refused"], ["allowance", "allowance"]] as const)("does not open with a speaking key that is %s", async (reason, why) => {
  const speaker = speakerStandIn();
  speaker.checkKey = async () => ({ ok: false, reason });
  await expect(call("groq", [], { speaker })).rejects.toMatchObject({ name: "CallRefused", why });
});

it("does not open in a language the speaking service has no voice for, and names the language", async () => {
  await expect(call("groq", [], { speaker: { ...speakerStandIn(), languages: () => ["en", "vi"] }, language: "th" })).rejects.toMatchObject({ name: "CallRefused", language: "th" });
});

it("lets the voice load as the call opens, with the picked model", async () => {
  const loaded: Array<string | undefined> = [];
  await call("groq", [], { speaker: { ...speakerStandIn(), warm: (model) => { loaded.push(model); } } });
  expect(loaded).toEqual(["stand-in-voice"]);
});

it("gives up opening when the thinker never answers, and says that it was the thinker", async () => {
  const thinker = thinkerStandIn();
  thinker.open = () => new Promise(() => {});
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  stops.push(() => { vi.useRealTimers(); });
  const opening = expect(call("groq", [], { thinker })).rejects.toMatchObject({ name: "CallRefused", because: { failedThinker: {} } });
  await vi.advanceTimersByTimeAsync(30_000);
  await opening;
});

describe("one failure before anything was heard of an answer", () => {
  it("of the speaking service passes: the sentence is asked for again", async () => {
    const { says, sees, talk, speaker, of } = await call("groq", [["Very well."]]);
    speaker.failsNextWith.push(new CallRefused("service", "too many at once"));
    says("how are you");
    await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
    expect(speaker.asked.map(({ text }) => text)).toEqual(["Very well.", "Very well."]);
    expect(of("closed")).toEqual([]);
  });

  it("of the thinker passes: it is asked again", async () => {
    const { says, sees, talk, thinker, line } = await call("groq", [[], ["Very well."]]);
    thinker.failsNextWith.push(new Error("The AI is overloaded."));
    line.note("The page is open.");
    says("how are you");
    await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
    expect(thinker.asked[1]).toContain("The page is open.");
  });

  it("goes on in the usual voice when the picked one is gone, and does not try the gone one again", async () => {
    const { says, sees, speaker, talk, of } = await call("groq", [["Very well."], ["Not much."]]);
    speaker.gone.add("ada");
    says("how are you");
    await sees(talk).toContain("voice: Very well.");
    await sees(() => of("voice-stopped")).toHaveLength(1);
    says("what is new");
    await sees(talk).toContain("voice: Not much.");
    expect(speaker.asked.map(({ voice, text }) => [voice, text])).toEqual([["ada", "Very well."], ["", "Very well."], ["", "Not much."]]);
    expect(of("closed")).toEqual([]);
  });
});

describe("an answer that failed for good", () => {
  const OVERLOADED = new Error("The AI is overloaded."), TOO_MANY = new CallRefused("service", "too many at once");

  it("of the thinker is owned up to in the call's language, the next question is answered, and a later failure does not end the call", async () => {
    const { says, sees, talk, of, thinker } = await call("groq", [[], [], ["Very well."]], { language: "vi" });
    const sorry = "voice: Xin lỗi, vừa rồi mình chưa trả lời được.";
    thinker.failsNextWith.push(OVERLOADED, OVERLOADED);
    says("how are you");
    await sees(talk).toEqual(["person: how are you", sorry]);
    says("are you there");
    await sees(talk).toContain("voice: Very well.");
    expect(thinker.asked.at(-1)).toContain('"how are you"');
    thinker.failsNextWith.push(OVERLOADED, OVERLOADED);
    says("and now");
    await sees(() => talk().filter((said) => said === sorry)).toHaveLength(2);
    expect(of("closed")).toEqual([]);
  });

  it("of the speaking service is owned up to, and the next question is answered", async () => {
    const { says, sees, talk, of, speaker } = await call("groq", [["The Falcon is the lightest."], ["Very well."]]);
    speaker.failsNextWith.push(TOO_MANY, TOO_MANY);
    says("which one");
    await sees(talk).toEqual(["person: which one", `voice: ${CANNOT_ANSWER}`]);
    says("how are you");
    await sees(talk).toContain("voice: Very well.");
    expect(of("closed")).toEqual([]);
  });

  it("of the speaking service ends the call when it cannot say that either", async () => {
    const { says, sees, of, speaker } = await call("groq", [["Very well."]]);
    speaker.failsWith = TOO_MANY;
    says("how are you");
    await sees(() => of("closed")).toMatchObject([{ why: "service", detail: "too many at once" }]);
  });

  it.each([
    ["refused", new CallRefused("refused", "HTTP 401")],
    ["allowance", new CallRefused("allowance", "HTTP 402")],
  ])("of the speaking service ends the call at once when the key is the reason: %s", async (why, failure) => {
    const { says, sees, of, speaker } = await call("groq", [["Very well."]]);
    speaker.failsWith = failure;
    says("how are you");
    await sees(() => of("closed")).toMatchObject([{ why }]);
    expect(speaker.asked).toHaveLength(1);
  });

  it("of a voice whose files are gone ends the call at once, and says what to download", async () => {
    const need = { kind: "download", model: "phonon", bytes: 5, downloads: ["phonon"] } as const, { says, sees, of, speaker } = await call("groq", [["Very well."]]);
    speaker.failsWith = new CallRefused("service", "files", { need });
    says("how are you");
    await sees(() => of("closed")).toMatchObject([{ why: "service", need }]);
    expect(speaker.asked).toHaveLength(1);
  });

  it("hands back the result it was asked to tell, and tells it when asked again", async () => {
    const { line, sees, talk, of, thinker, handedOver } = await call("groq", [[], [], ["The Falcon is the lightest."]]);
    const result = { resultId: "r1", kind: "result", full: "Falcon: 900 g.", gist: "", when: "at-a-pause" } as const;
    thinker.failsNextWith.push(OVERLOADED, OVERLOADED);
    line.say(result);
    await sees(() => of("untold")).toMatchObject([{ resultIds: ["r1"] }]);
    line.say({ ...result, again: true });
    await sees(talk).toEqual([`voice: ${CANNOT_ANSWER}`, "voice: The Falcon is the lightest."]);
    expect(thinker.asked.at(-1)).toContain("Falcon: 900 g.");
    expect(handedOver()).toEqual([CANNOT_ANSWER, "The Falcon is the lightest."]);
    expect(of("told")).toMatchObject([{ turnId: of("voice-words").at(-1)!.turnId, resultIds: ["r1"] }]);
  });
});

describe.each([
  ["signed-out", new ReplyFailed("Not logged in · Please run /login", "signed_out")],
  ["signed-out", new Error("HTTP 401 Unauthorized: invalid api key")],
  ["used-up", new ReplyFailed("This Claude account has reached its weekly limit.", "usage_limit")],
  ["used-up", new Error("HTTP 429: You exceeded your current quota (insufficient_quota)")],
] as const)("an AI that is %s: %s", (why, failure) => {
  it("does not let the call open, and is named as the reason", async () => {
    const thinker = thinkerStandIn();
    thinker.open = async () => { throw failure; };
    await expect(call("groq", [], { thinker })).rejects.toMatchObject({ name: "CallRefused", because: { failedThinker: { why } } });
  });

  it("ends the call at once, without being asked again", async () => {
    const { says, sees, of, thinker } = await call("groq", []);
    thinker.failsWith = failure;
    says("how are you");
    await sees(() => of("closed")).toMatchObject([{ why: "service", failedThinker: { why } }]);
    expect(thinker.asked).toHaveLength(1);
  });
});

it("does not open when the AI refuses for another reason, and passes on its words", async () => {
  const thinker = thinkerStandIn();
  thinker.open = async () => { throw new Error("Codex kept tools of its own on."); };
  await expect(call("groq", [], { thinker })).rejects.toMatchObject({ name: "CallRefused", because: { failedThinker: { said: "Codex kept tools of its own on." } } });
});

it("keeps waiting for a thinker that shows it is at work", async () => {
  const thinker = thinkerStandIn();
  let isAtWork = () => {};
  thinker.open = async () => ({ close: async () => {}, reply: (_said, on, signal) => new Promise((_, stopped) => {
    isAtWork = () => on({ type: "working" });
    signal.addEventListener("abort", () => stopped(signal.reason), { once: true });
  }) });
  const { line, talk, of, sees } = await call("groq", [], { thinker });
  vi.useFakeTimers();
  stops.push(() => { vi.useRealTimers(); });
  line.say({ kind: "line", full: "Hello.", gist: "", when: "now" });
  for (let nth = 0; nth < 4; nth += 1) {
    await vi.advanceTimersByTimeAsync(20_000);
    isAtWork();
  }
  expect(of("closed")).toEqual([]);
  expect(talk()).toEqual([]);
  await vi.advanceTimersByTimeAsync(30_000);
  vi.useRealTimers();
  await sees(talk).toEqual([`voice: ${CANNOT_ANSWER}`]);
});

it("ends a turn sooner when hearing says that the sentence sounded complete, and gives hearing the likely languages", async () => {
  const given: OpenDictation[] = [], live: DictationService = {
    id: "local", words: "live", takesVocabulary: () => false,
    open: async (input, on) => {
      given.push(input);
      return {
        sound: () => { on({ type: "words", settled: "how are you", loose: "" }); on({ type: "sentence-ended", probability: 0.9 }); },
        finish: () => on({ type: "done", text: "how are you" }), cancel: () => {},
      };
    },
  };
  const { startsTalking, isQuiet, sees, talk, of } = await call("groq", [["Very well."]], { hearsWith: live, pause: "patient", likely: ["vi", "en"], language: "auto" });
  startsTalking("how are you");
  await sees(() => of("person-words").length).toBeGreaterThan(0);
  isQuiet(1_000);
  await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
  expect(given.at(-1)!.likelyLanguages).toEqual(["vi", "en"]);
});

it("does not open when hearing on this computer fails as it opens", async () => {
  const lacksItsFile: DictationService = {
    id: "local", words: "live", takesVocabulary: () => false,
    open: async (_input, on) => {
      setImmediate(() => on({ type: "failed", why: "nothing-set-up", missingLanguage: "vi" }));
      return { sound: () => {}, finish: () => {}, cancel: () => {} };
    },
  };
  await expect(call("groq", [], { hearsWith: lacksItsFile })).rejects.toMatchObject({ name: "CallRefused", why: "service" });
});

it("reads a word in brackets aloud as a word, never as an instruction to the voice", async () => {
  const { says, sees, of, speaker } = await call("groq", [["The note says [laugh] twice. Then comes <sigh>."]]);
  says("read me the note");
  await sees(() => of("voice-stopped")).toHaveLength(1);
  expect(speaker.asked.map(({ text }) => text).join(" ")).toBe("The note says laugh twice. Then comes sigh.");
});

it("marks words begun while the voice was still heard, and not those begun in silence", async () => {
  const { says, sees, of } = await call("groq", [[THREE.join(" ")], ["Fine."]]);
  says("how are you");
  await sees(() => of("sound").length).toBeGreaterThan(0);
  says("doing very well");
  await sees(() => of("person-words").filter(({ final }) => final).map(({ text, overVoice }) => ({ text, overVoice }))).toEqual([{ text: "how are you", overVoice: undefined }, { text: "doing very well", overVoice: true }]);
});

it.each([["delegate", "check_on_work"], ["check_on_work", "delegate"]])("answers once when one reply calls %s and then %s", async (first, second) => {
  const argsOf = (name: string) => name === "delegate" ? { request: "Compare the laptops" } : {};
  const { line, says, sees, talk, of, thinker, handedOver } = await call("groq", [[{ call: first, args: argsOf(first) }, { call: second, args: argsOf(second) }, "It is on its way."]]);
  says("compare the laptops, and how far is the mail");
  for (const [nth, name] of [first, second].entries()) {
    const id = `call_${nth + 1}`;
    if (name === "delegate") {
      await sees(() => of("job")).toMatchObject([{ jobId: id }]);
      line.took(id, "new-work");
    } else {
      await sees(() => of("look-up")).toMatchObject([{ lookUpId: id }]);
      line.answerCalled(id, "The mail is being written.", "speak");
    }
  }
  await sees(talk).toEqual(["person: compare the laptops, and how far is the mail", "voice: It is on its way."]);
  expect(thinker.toolAnswers).toEqual([first, second].map((name) => name === "delegate" ? expect.stringContaining("It is under way") : "The mail is being written."));
  expect(handedOver()).toEqual(["It is on its way."]);
  expect(thinker.asked).toHaveLength(1);
});

describe("a result it was asked to tell", () => {
  const RESULT = { resultId: "r1", kind: "result", full: "Falcon: 900 g.", gist: "", when: "at-a-pause" } as const;

  it.each<[string, Step[]]>([["chooses to keep quiet", [{ call: "keep_quiet" }, "Hm."]], ["writes nothing", []]])("is not told in the next turn when the thinker %s, and is told when asked again", async (_how, step) => {
    const { line, says, sees, talk, of, thinker, handedOver } = await call("groq", [step, ["It is sunny."], ["The Falcon is the lightest."]]);
    line.say(RESULT);
    if (step.length) {
      await sees(() => of("silence")).toMatchObject([{ silenceId: "call_1" }]);
      line.answerCalled("call_1", SAY_NOTHING, "stay-silent");
    }
    await sees(() => of("untold")).toMatchObject([{ resultIds: ["r1"] }]);
    await sees(() => thinker.thinking).toBe(0);
    says("how is the weather");
    await sees(talk).toEqual(["person: how is the weather", "voice: It is sunny."]);
    expect(of("told")).toEqual([]);
    line.say({ ...RESULT, again: true });
    await sees(talk).toContain("voice: The Falcon is the lightest.");
    expect(thinker.asked.at(-1)).toContain("Falcon: 900 g.");
    expect(handedOver()).toEqual(["It is sunny.", "The Falcon is the lightest."]);
    expect(of("told")).toMatchObject([{ turnId: of("voice-words").at(-1)!.turnId, resultIds: ["r1"] }]);
  });

  it("is told once each when two land at the same moment", async () => {
    const { line, sees, talk, of, thinker, handedOver } = await call("groq", [["The Falcon is the lightest."], ["And the mail is sent."]]);
    line.say(RESULT);
    line.say({ ...RESULT, resultId: "r2", full: "The mail is sent." });
    await sees(talk).toEqual(["voice: The Falcon is the lightest.", "voice: And the mail is sent."]);
    expect(thinker.asked).toEqual([expect.stringContaining("Falcon: 900 g."), expect.stringContaining("The mail is sent.")]);
    expect(handedOver()).toEqual(["The Falcon is the lightest.", "And the mail is sent."]);
    expect(of("told").map(({ resultIds }) => resultIds)).toEqual([["r1"], ["r2"]]);
    expect(of("untold")).toEqual([]);
  });

  it("stops being told when the person talks over it, and what they said is answered", async () => {
    const { line, says, sees, talk, of, thinker, speaker, handedOver, heardSound } = await call("groq", [[THREE.join(" ")], ["All right."]]);
    line.say(RESULT);
    await sees(() => of("told")).toHaveLength(1);
    expect(thinker.asked[0]).toContain("Falcon: 900 g.");
    expect(heardSound().length).toBeGreaterThan(0);
    says("never mind that");
    await sees(talk).toEqual(["person: never mind that", "voice: All right."]);
    const toldBeforeTheCut = handedOver().slice(0, -1);
    expect(toldBeforeTheCut).toEqual(THREE.slice(0, Math.max(1, toldBeforeTheCut.length)));
    expect(handedOver().at(-1)).toBe("All right.");
    expect(speaker.stopped).toEqual([toldBeforeTheCut.at(-1)]);
    expect(of("cut-off").map(({ turnId }) => turnId)).toEqual(of("told").map(({ turnId }) => turnId));
    expect(thinker.asked).toHaveLength(2);
  });

  it("is handed back once, not told twice, when a noise cuts in before its first sound", async () => {
    const { line, sees, talk, of, thinker, microphone, isQuiet, handedOver } = await call("groq", [["Too late."], ["The Falcon is the lightest."]], { firstTextMs: 400 });
    line.say(RESULT);
    await sees(() => thinker.thinking).toBe(1);
    hearing.script.push("");
    microphone(9_000, 1_500);
    isQuiet();
    await sees(() => of("untold")).toMatchObject([{ resultIds: ["r1"] }]);
    line.say({ ...RESULT, again: true });
    await sees(talk).toEqual(["voice: The Falcon is the lightest."]);
    expect(thinker.asked).toHaveLength(2);
    expect(thinker.asked.at(-1)).toContain("Falcon: 900 g.");
    expect(handedOver()).toEqual(["The Falcon is the lightest."]);
    expect(of("told")).toHaveLength(1);
  });

  it("is handed back when a line that must be said now takes its place", async () => {
    const { line, sees, talk, of, thinker } = await call("groq", [["Too late."], ["May I delete it?"]], { firstTextMs: 400 });
    line.say(RESULT);
    await sees(() => thinker.thinking).toBe(1);
    line.say({ kind: "approval", full: "Delete the folder?", gist: "", when: "now" });
    await sees(talk).toEqual(["voice: May I delete it?"]);
    expect(of("untold")).toMatchObject([{ resultIds: ["r1"] }]);
    expect(of("told")).toEqual([]);
  });
});

it("goes on with the answer when a long noise without words cut it off", async () => {
  const { says, sees, talk, of, thinker, microphone, isQuiet } = await call("groq", [[THREE.join(" ")], ["Where was I?"]]);
  says("how are you");
  await sees(() => of("sound").length).toBeGreaterThan(0);
  hearing.script.push("");
  microphone(9_000, 1_500);
  isQuiet();
  await sees(talk).toEqual(["person: how are you", "voice: Where was I?"]);
  expect(thinker.asked[1]).toContain("Only a noise");
});

it("closes when the hearing service is lost for good while the person talks", async () => {
  const { startsTalking, sees, of } = await call("deepgram", []);
  startsTalking("how are you");
  await sees(() => of("person-words").length).toBeGreaterThan(0);
  await hearing.stop();
  await sees(() => of("closed")).toMatchObject([{ why: "network" }]);
});

it("hears a turn again when the line drops after the person has finished and before the last words came", async () => {
  hearing.lastWordsAfterMs = 1_000;
  const { startsTalking, isQuiet, sees, talk, of, thinker } = await call("deepgram", [["Very well."]]);
  startsTalking("how are you");
  await sees(() => of("person-words").length).toBeGreaterThan(0);
  isQuiet();
  await sees(() => of("person-stopped")).toHaveLength(1);
  hearing.script.push("how are you");
  hearing.drop();
  await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
  expect(thinker.asked).toEqual(["how are you"]);
});

it("keeps a name with a title in one sentence", async () => {
  const { says, sees, of, speaker } = await call("deepgram", [["Ask Dr. Smith about it. He is in."]]);
  says("whom do I ask");
  await sees(() => of("voice-stopped")).toHaveLength(1);
  expect(speaker.asked.map(({ text }) => text)).toEqual(["Ask Dr. Smith about it.", "He is in."]);
});

it("cuts sentences in a language without spaces", async () => {
  const { says, sees, talk, speaker } = await call("deepgram", [["元気です。", "今日は晴れです。"]]);
  says("元気ですか");
  await sees(talk).toEqual(["person: 元気ですか", "voice: 元気です。今日は晴れです。"]);
  expect(speaker.asked.map(({ text }) => text)).toEqual(["元気です。", "今日は晴れです。"]);
});

it("hears a turn again when the line to the hearing service drops once", async () => {
  const { startsTalking, isQuiet, sees, talk, of } = await call("deepgram", [["Very well."]]);
  startsTalking("how are you");
  await sees(() => of("person-words").length).toBeGreaterThan(0);
  hearing.script.push("how are you");
  hearing.drop();
  await sees(() => hearing.script).toEqual([]);
  isQuiet();
  await sees(talk).toEqual(["person: how are you", "voice: Very well."]);
});
