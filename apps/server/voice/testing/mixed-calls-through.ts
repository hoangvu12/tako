import { describe, expect, it } from "vite-plus/test";

import { nothingStarted } from "../job-tools.ts";
import { msOf, soundOf } from "../stand-in/parts.ts";
import { call, CANNOT_ANSWER, FIRST_SOUND_MS, hearing, onAMixedCall, THREE } from "./mixed-call-rig.ts";

const NOISE = 2_000, BACKGROUND_VOICE = 1_200;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const mixedCallsThrough = (hears: "deepgram" | "groq") => describe(`a call that hears through ${hears}, thinks and speaks elsewhere`, () => {
  onAMixedCall();

  it("answers a short question with three sentences in order and without a gap", async () => {
    const { says, sees, talk, of, events, heardSound, thinker, speaker } = await call(hears, [[THREE.join(" ")]]);
    says("how are you");
    await sees(() => of("voice-stopped")).toHaveLength(1);
    expect(talk()).toEqual(["person: how are you", `voice: ${THREE.join(" ")}`]);
    expect(events.map(({ type }) => type).filter((type, nth, all) => type !== all[nth - 1] && !type.endsWith("-words"))).toEqual(["open", "person-started", "person-stopped", ...Array(3).fill("sound"), "voice-stopped"]);
    expect(heardSound()).toEqual(Buffer.concat(THREE.map((text, nth) => soundOf(nth + 1, msOf(text)))));
    expect(speaker.asked).toEqual(THREE.map((text, nth) => ({ key: "speaking-key", model: "stand-in-voice", voice: "ada", speed: 1, language: "en", likely: [], text, before: THREE.slice(0, nth).join(" ") })));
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
