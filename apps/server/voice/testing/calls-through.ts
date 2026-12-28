import { describe, expect, it } from "vite-plus/test";

import type { CallService } from "../contract.ts";
import { landedOf, nothingStarted, SAY_NOTHING, TOO_LONG } from "../job-tools.ts";
import { LOOK_UPS } from "../look-ups/look-ups.ts";
import { NEWS_TOLD, STAND_IN_KEYS, type Message } from "../stand-in/call.ts";
import { CHATTER, asked, call, kits, pause, timesIn, typed, type CallWay } from "./service-calls.ts";

const newsOf = ({ saysResults }: CallService, full = "The Falcon is the lightest."): string => saysResults === "exact" ? "The Falcon is the lightest." : `${NEWS_TOLD} ${full}`;

export const callsThrough = (service: CallWay) => describe.each([[service, kits[service]]] as const)("a call through %s", (id, kit) => {
  it("knows the bot and the chat so far, and carries both sides' words and sound", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    expect(remote.openingInstructions).toContain("You are Ada.");
    expect(remote.openingInstructions).toContain("Done: two fixes.");
    remote.person("good morning", { say: "Good morning to you. How are you?" });
    await sees(talk).toEqual(["person: good morning", "voice: Good morning to you. How are you?"]);
    const [{ turnId } = { turnId: "" }] = of("voice-stopped");
    expect(of("voice-words").every((event) => event.turnId === turnId)).toBe(true);
    if (service.sound === "direct") return expect(line.answer).toContain("v=0");
    expect(of("sound").every((event) => event.turnId === turnId)).toBe(true);
    expect(of("sound").reduce((bytes, { pcm }) => bytes + pcm.length, 0)).toBeGreaterThan(service.outputRate * 2);
    line.sound(new Uint8Array(3_200));
    await remote.until(() => remote.microphoneBytes >= 3_200);
  });

  it("gives a turn of the call's next line another name than any of the line before", async () => {
    const kitted = await kit(), names: string[] = [];
    for (const words of ["good morning", "thank you"]) {
      const { remote, of, sees, talk } = await call(kitted);
      remote.person(words, { say: "Hello." });
      await sees(talk).toEqual([`person: ${words}`, "voice: Hello."]);
      names.push(...new Set([...of("person-words"), ...of("voice-words")].map(({ turnId }) => turnId)));
    }
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(4);
  });

  it("stops the voice when the person talks over it", async () => {
    const { standIn, service } = await kit();
    const { remote, events, of, sees, talk } = await call({ standIn, service });
    remote.say("Once upon a time there was a sea. It was deep.", 20);
    await sees(() => of("voice-words").length).toBeGreaterThan(0);
    const { turnId } = of("voice-words")[0]!;
    remote.startTalking();
    remote.finishTalking("stop", { say: "All right." });
    await sees(talk).toContain("voice: All right.");
    expect(of("person-started")).not.toEqual([]);
    const cut = events.findIndex(({ type }) => type === "person-started"), said = events.findIndex((event) => event.type === "person-words" && event.final);
    expect(events.slice(cut, said).filter(({ type }) => type === "sound")).toEqual([]);
    if (service.sound === "relay") expect(of("cut-off")).toEqual([{ type: "cut-off", turnId }]);
    expect(talk()).toContain("person: stop");
  });

  it("keeps one turn whole through repeated starts, words in pieces and constant chatter, and cuts nothing that had ended", async () => {
    const { standIn, service } = await kit();
    const { remote, of, sees, talk } = await call({ standIn, service });
    remote.keepSending(CHATTER[id], 20);
    remote.startTalking();
    remote.startTalking();
    remote.finishTalking("good morning", { say: "Good morning to you. How are you? It is sunny." });
    await sees(talk).toEqual(["person: good morning", "voice: Good morning to you. How are you? It is sunny."]);
    if (id !== "deepgram") expect(of("person-started").length).toBe(1);
    await sees(() => of("voice-stopped").length).toBe(1);
    remote.startTalking();
    remote.finishTalking("thank you", { say: "Any time." });
    await sees(talk).toEqual(["person: good morning", "voice: Good morning to you. How are you? It is sunny.", "person: thank you", "voice: Any time."]);
    expect(of("cut-off")).toEqual([]);
  });

  it("hands a job over after the words that asked for it, and goes on talking", async () => {
    const { standIn, service } = await kit();
    const { line, remote, events, of, sees, talk } = await call({ standIn, service });
    remote.person("compare the three laptops", { delegate: "Compare three laptops" });
    await sees(() => of("job")).toEqual([{ type: "job", jobId: "fc_1", ...(service.sound === "direct" ? {} : { writtenTask: "Compare three laptops" }) }]);
    line.took("fc_1", "new-work");
    await sees(talk).toEqual(["person: compare the three laptops", "voice: I'm on it."]);
    if (service.sound === "relay") {
      expect(remote.jobsTaken).toEqual(["fc_1"]);
      expect(events.findIndex((event) => event.type === "person-words" && event.final)).toBeLessThan(events.findIndex(({ type }) => type === "job"));
    }
    remote.person("tell me a joke meanwhile", { say: "Why did the laptop cross the road?" });
    await sees(talk).toContain("voice: Why did the laptop cross the road?");
  });

  it("tells the voice that a job was too long, and never that it is under way", async () => {
    const { standIn, service } = await kit();
    if (service.sound === "direct") return;
    const { line, remote, of, sees } = await call({ standIn, service });
    remote.person("compare the three laptops", { delegate: "Compare three laptops" });
    await sees(() => of("job")).toHaveLength(1);
    line.answerCalled("fc_1", TOO_LONG, "speak");
    await sees(() => remote.jobsTaken).toEqual(["fc_1"]);
    const answers = JSON.stringify(remote.received);
    expect(answers).toContain("Nothing was started");
    expect(answers).not.toContain("It is under way.");
  });

  it("says a result once the voice has finished, and cuts nothing for it", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    remote.person("compare the three laptops", { delegate: "Compare three laptops" });
    await sees(() => of("job").length).toBe(1);
    line.took("fc_1", "new-work");
    await sees(talk).toContain("voice: I'm on it.");
    remote.person("tell me a story", { say: "Once there was a sea. It was deep.", seconds: 2 });
    await sees(() => of("voice-words").at(-1)?.text).toContain("sea");
    line.say({ jobId: "fc_1", kind: "result", full: "The Falcon is the lightest of the three.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    // GPT-Live does not say where one of its turns ends and the next begins.
    await sees(() => talk().join(" / ").replaceAll("deep. / voice: ", "deep. ")).toBe(
      `person: compare the three laptops / voice: I'm on it. / person: tell me a story / voice: Once there was a sea. It was deep. ${newsOf(service, "The Falcon is the lightest of the three.")}`,
    );
    expect(remote.saidAloud.join(" ")).toBe(`I'm on it. Once there was a sea. It was deep. ${newsOf(service, "The Falcon is the lightest of the three.")}`);
    expect(of("cut-off")).toEqual([]);
    expect(remote.askedToSay).toHaveLength(1);
    expect(remote.knows.filter((text) => text.includes("The Falcon is the lightest"))).toHaveLength(1);
  }, 20_000);

  it.runIf(id === "openai")("knows a result that lands while the person talks before they have finished", async () => {
    const { standIn, service } = await kit();
    const { line, remote } = await call({ standIn, service });
    remote.startTalking();
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await remote.until(() => remote.knows.some((text) => text.includes("The Falcon is the lightest.")), 2_000);
  });

  it.runIf(id !== "deepgram" && id !== "openai" && id !== "separate parts")("knows a result that lands while the person talks before they have finished, and is asked to tell it once", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    remote.startTalking();
    await sees(() => of("person-started").length).toBe(1);
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await remote.until(() => remote.knows.some((text) => text.includes("The Falcon is the lightest.")), 2_000);
    expect(remote.personTalking).toBe(true);
    remote.finishTalking("and the price", { say: "The Falcon is it, at nine hundred." });
    await sees(() => of("voice-stopped").length).toBeGreaterThanOrEqual(1);
    await pause(4_000);
    expect(remote.knows.filter((text) => text.includes("The Falcon is the lightest."))).toHaveLength(1);
    expect(remote.askedToSay).toHaveLength(1);
    expect(remote.saidAloud).toEqual(["The Falcon is it, at nine hundred.", `${NEWS_TOLD} The Falcon is the lightest.`]);
    expect(of("cut-off")).toEqual([]);
  }, 20_000);

  it.runIf(id === "elevenlabs" || id === "gemini")("tells a result although the service never said that the person stopped", async () => {
    const { standIn, service } = await kit();
    const { line, remote, sees } = await call({ standIn, service });
    remote.startTalking();
    remote.personTalking = false;
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await expect.poll(() => remote.askedToSay.length, { timeout: 16_000 }).toBe(1);
    await sees(() => remote.talking).toBe(true);
  }, 25_000);

  it.runIf(id !== "openai" && id !== "xai")("knows how much was heard of what the person talked over", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    remote.say("The Falcon is the lightest and the Wren the cheapest.", 20);
    await sees(() => of("voice-words").length).toBeGreaterThan(0);
    remote.startTalking();
    await sees(() => of("cut-off").length).toBe(1);
    line.heard(of("cut-off")[0]!.turnId, 400, "The Falcon");
    remote.finishTalking("stop");
    await remote.learns('heard only: "The Falcon"');
    expect(remote.askedToSay).toEqual([]);
  });

  it.runIf(id !== "openai")("stays silent after a hand-over that started nothing", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    for (const [nth, request] of ["Compare the laptops.", "Look whether the laptops are compared.", "Ask for the comparison."].entries()) {
      remote.person("compare the laptops");
      void remote.handsOver(request);
      await sees(() => of("job").length).toBe(nth + 1);
      line.answerCalled(`fc_${nth + 1}`, nothingStarted("No work is going on."), "stay-silent");
      await sees(() => remote.jobsTaken.length).toBe(nth + 1);
    }
    await pause(1_500);
    expect(remote.saidAloud).toEqual([]);
  });

  it("names the turn in which the voice told a result", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    await sees(() => of("told")).toEqual([{ type: "told", turnId: expect.any(String), resultIds: ["r1"] }]);
    await sees(() => of("voice-words").map(({ turnId }) => turnId)).toContain(of("told")[0]!.turnId);
    await sees(() => remote.saidAloud.join(" ")).toBe(newsOf(service));
    expect(remote.knows.join(" ")).toContain("The Falcon is the lightest.");
    expect(remote.askedToSay).toHaveLength(1);
  });

  it.runIf(id === "gemini" || id === "xai")("waits with a result while the person's sound still comes, also when none of it became words yet", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    remote.startTalking();
    await sees(() => of("person-started").length).toBe(1);
    const loud = new Uint8Array(new Int16Array(1_600).fill(6_000).buffer), microphone = setInterval(() => line.sound(loud), 100);
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await pause(15_000);
    clearInterval(microphone);
    expect(remote.askedToSay).toEqual([]);
  }, 30_000);

  it.runIf(id !== "openai").each(LOOK_UPS.map(({ name }) => name))("looks up with %s without giving a job, and talks from the answer", async (name) => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    expect(JSON.stringify([remote.received, "account" in standIn ? [...(standIn as unknown as { account: { tools: Map<string, Message> } }).account.tools.values()] : []])).toContain(`"name":"${name}"`);
    remote.person("is it done yet");
    const answer = remote.looksUp(name, { words: "laptops" });
    await sees(() => of("look-up").map(({ args, ...event }) => ({ ...event, args: typeof args === "string" ? JSON.parse(args) : args }))).toEqual([{ type: "look-up", lookUpId: "fc_1", name, args: { words: "laptops" } }]);
    line.answerCalled("fc_1", "No work is going on.", "speak");
    expect(await answer).toBe("No work is going on.");
    await sees(talk).toEqual(["person: is it done yet", "voice: This is where it stands."]);
    expect(remote.saidAloud).toEqual(["This is where it stands."]);
    expect(of("job")).toEqual([]);
  });

  it.runIf(id !== "openai")("ends a turn without a word when nothing is wanted from it, and answers the next one", async () => {
    const { standIn, service } = await kit();
    const { line, remote, events, of, sees, talk } = await call({ standIn, service });
    remote.person("Sam, can you close the door please");
    const quiet = remote.keepsQuiet();
    if (id !== "elevenlabs") {
      await sees(() => of("silence")).toMatchObject([{ silenceId: "fc_1" }]);
      line.answerCalled("fc_1", SAY_NOTHING, "stay-silent");
    }
    await quiet;
    await pause(1_500);
    expect(remote.saidAloud).toEqual([]);
    expect(events.filter(({ type }) => type === "job")).toEqual([]);
    remote.person("and what about you", { say: "I am here." });
    await sees(talk).toContain("voice: I am here.");
  });

  it.runIf(id !== "openai" && id !== "separate parts")("asks once for a result that a slow voice is about to tell, whatever hand-over is answered in silence meanwhile", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    remote.thinksForMs = 1_500;
    line.note(landedOf("The Falcon is the lightest."), "result");
    void remote.handsOver("Is it back?");
    await sees(() => of("job").length).toBe(1);
    line.say({ resultId: "r1", again: true, kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    await sees(() => remote.askedToSay.length).toBe(1);
    line.answerCalled("fc_1", nothingStarted("No work is going on."), "stay-silent");
    void remote.handsOver("Is it back now?");
    await sees(() => of("job").length).toBe(2);
    line.answerCalled("fc_2", nothingStarted("No work is going on."), "stay-silent");
    await sees(() => of("told").map(({ resultIds }) => resultIds)).toEqual([["r1"]]);
    await pause(3_500);
    expect(of("untold")).toEqual([]);
    expect(remote.saidAloud).toEqual([`${NEWS_TOLD} The Falcon is the lightest.`]);
  }, 20_000);

  it("says a result once that landed while empty hand-overs overlapped, when they end", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees } = await call({ standIn, service });
    const timesSaid = () => remote.saidAloud.filter((text) => text.includes("The Falcon is the lightest.")).length;
    void remote.handsOverNothing();
    await sees(() => of("job").length).toBe(1);
    line.say({ resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    void remote.handsOverNothing();
    await sees(() => of("job").length).toBe(2);
    for (const { jobId } of of("job")) line.answerCalled(jobId, nothingStarted("No work is going on."), "stay-silent");
    await expect.poll(timesSaid, { timeout: 5_000 }).toBe(1);
    await pause(4_000);
    expect(timesSaid()).toBe(1);
    expect(of("untold")).toEqual([]);
  }, 20_000);

  it.runIf(id !== "openai").each([["repeats itself", true], ["says nothing twice", false]] as const)("says two results that land close together once each, with a voice that %s", async (_which, repeats) => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, toldAsSaid } = await call({ standIn, service });
    const results = { r1: "The Falcon is the lightest.", r2: "The Heron is sold out." };
    remote.repeatsWhatItToldWhenAskedAgain = repeats;
    void remote.handsOverNothing();
    await sees(() => of("job").length).toBe(1);
    for (const [resultId, full] of Object.entries(results)) {
      await pause(200);
      line.note(landedOf(full), "result");
      line.say({ resultId, kind: "result", full, gist: full, when: "at-a-pause" });
    }
    await pause(300);
    line.answerCalled("fc_1", nothingStarted("No work is going on."), "stay-silent");
    await pause(9_000);
    expect(Object.values(results).map((full) => timesIn(remote.saidAloud, full))).toEqual([1, 1]);
    expect(toldAsSaid().toSorted()).toEqual([["r1", expect.stringContaining(results.r1)], ["r2", expect.stringContaining(results.r2)]]);
  }, 20_000);

  it.runIf(id !== "openai").each([["once", 1], ["twice", 2], ["three times", 3]])("says a result once, after them, when the person speaks %s between the request and its first sound", async (_often, times) => {
    const { standIn, service } = await kit();
    const { line, remote, asksAgainLikeTheCall, toldAsSaid } = await call({ standIn, service });
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    remote.thinksForMs = 1_500;
    if (service.saysResults === "exact") line.note(landedOf(result.full), "result");
    line.say(result);
    for (let nth = 1; nth <= times; nth += 1) {
      await remote.until(() => remote.askedToSay.length === nth);
      await pause(300);
      expect(remote.saidAloud).toEqual([]);
      remote.startTalking();
      await pause(300);
      remote.finishTalking("hm");
    }
    await pause(9_000);
    expect({ said: timesIn(remote.saidAloud, result.full), told: toldAsSaid() }).toEqual({ said: 1, told: [["r1", expect.stringContaining(result.full)]] });
  }, 40_000);

  it.runIf(id !== "openai")("is asked for a result five times and no more when the person speaks before each first sound", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, asksAgainLikeTheCall } = await call({ standIn, service });
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" } as const;
    asksAgainLikeTheCall(result);
    remote.thinksForMs = 1_500;
    line.say(result);
    for (let nth = 1; nth <= 6; nth += 1) {
      if (nth <= 5) await remote.until(() => remote.askedToSay.length === nth);
      await pause(300);
      remote.startTalking();
      await pause(300);
      remote.finishTalking("hm");
    }
    await pause(6_000);
    expect({ asked: remote.askedToSay.length, said: timesIn(remote.saidAloud, result.full), told: of("told") }).toEqual({ asked: 5, said: 0, told: [] });
  }, 45_000);

  it.runIf(id !== "openai")("does not take a result for told in the turn after the voice stayed silent about it, and tells it when asked again", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    const result = { resultId: "r1", kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" } as const;
    remote.isQuietWhenNextAskedToSpeak();
    remote.person("hello", { say: "Hello." });
    await sees(() => of("person-words").length).toBeGreaterThan(0);
    line.say(result);
    await sees(() => remote.askedToSay.length).toBe(1);
    if (service.tellsSilence) {
      await sees(() => of("silence").length).toBe(1);
      line.answerCalled(of("silence")[0]!.silenceId, SAY_NOTHING, "stay-silent");
      await sees(() => of("untold")).toEqual([{ type: "untold", resultIds: ["r1"], isInterrupted: false }]);
    }
    await pause(500);
    remote.person("how is the weather", { say: "It is sunny." });
    await sees(talk).toContain("voice: It is sunny.");
    expect(of("untold")).toEqual([{ type: "untold", resultIds: ["r1"], isInterrupted: !service.tellsSilence }]);
    expect(of("told")).toEqual([]);
    line.say({ ...result, again: true });
    await sees(talk).toContainEqual(expect.stringContaining(NEWS_TOLD));
    const [{ turnId } = { turnId: "" }] = of("told");
    expect(of("voice-words").findLast((event) => event.turnId === turnId)?.text).toContain(NEWS_TOLD);
  }, 20_000);

  it.runIf(id === "gemini" || id === "xai")("names the person's turn it stayed silent about, also for words of it that come late", async () => {
    const { remote, of, sees } = await call(await kit());
    remote.startTalking();
    remote.personTalking = false;
    void remote.keepsQuiet().catch(() => {});
    await sees(() => of("silence").length).toBe(1);
    remote.wordsArriveLate("yes");
    await sees(() => of("person-words").length).toBeGreaterThan(0);
    expect(new Set(of("person-words").map(({ turnId }) => turnId))).toEqual(new Set([of("silence")[0]!.answersTurn]));
  });

  it.runIf(id === "gemini" || id === "xai")("asks for no second reply when the voice said what it is on before it handed the job over", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    remote.person("compare the laptops", { delegate: "Compare the laptops", announced: "Comparing them now." });
    await sees(() => of("job")).toHaveLength(1);
    line.took("fc_1", "new-work");
    await sees(() => remote.jobsTaken).toEqual(["fc_1"]);
    await pause(1_000);
    expect(talk()).toEqual(["person: compare the laptops", "voice: Comparing them now."]);
  });

  it.runIf(id !== "openai")("lets the voice finish its reply to a job it gave when a note comes right behind", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    remote.person("compare the three laptops", { delegate: "Compare three laptops" });
    await sees(() => of("job").length).toBe(1);
    line.took("fc_1", "new-work");
    line.note("Progress: reading a page");
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "The Falcon is the lightest.", when: "at-a-pause" });
    await sees(talk).toContain("voice: I'm on it.");
    await remote.learns("The Falcon is the lightest.");
    expect(remote.knows[0]).toContain("Progress: reading a page");
    await sees(() => remote.saidAloud.join(" ")).toBe(`I'm on it. ${newsOf(service)}`);
    expect(of("cut-off")).toEqual([]);
  });

  it.runIf(id === "elevenlabs" || id === "gemini")("does not take a voice cut by a line of the app's own for the person talking", async () => {
    const { line, remote, of, sees, talk } = await call(await kit());
    remote.say("Once there was a sea.", 3);
    line.say({ kind: "result", full: "The Falcon is the lightest.", gist: "", when: "at-a-pause" });
    await remote.until(() => remote.askedToSay.length === 1);
    line.say({ kind: "line", full: "The page is ready.", gist: "", when: "at-a-pause" });
    await sees(talk).toEqual([`voice: ${NEWS_TOLD} The Falcon is the lightest.`, `voice: ${NEWS_TOLD}`]);
    expect(of("person-started")).toEqual([]);
  });

  it("answers what the person typed once the voice has finished, and never takes it for words they said", async () => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, talk } = await call({ standIn, service });
    remote.person("I will give you a link", { say: "Go ahead, I am waiting for it.", seconds: 1 });
    await sees(() => of("voice-words").length).toBeGreaterThan(0);
    line.typedInChat(typed("https://example.com/a?b=1&c=%20d"));
    await sees(() => talk().join(" / ").replaceAll("it. / voice: ", "it. ")).toBe("person: I will give you a link / voice: Go ahead, I am waiting for it. Here is what came back.");
    expect(remote.askedToSay).toEqual([expect.stringContaining("https://example.com/a?b=1&c=%20d")]);
    expect(of("cut-off")).toEqual([]);
  });

  it("takes a quiet note without a word about it", async () => {
    const { standIn, service } = await kit();
    const { line, remote, sees, talk } = await call({ standIn, service });
    line.note("The bot is reading the reviews now.");
    const isNoted = () => remote.until(() => remote.toldQuietly.some((note) => note.includes("reading the reviews")));
    if (id !== "separate parts") await isNoted();
    remote.person("are you there", { say: "Yes." });
    await sees(talk).toEqual(["person: are you there", "voice: Yes."]);
    await isNoted();
    expect(remote.askedToSay).toEqual([]);
  });

  it.each([["refused", "a-wrong-key"], ["allowance", STAND_IN_KEYS.empty]] as const)("tells a key that is %s", async (why, key) => {
    const { service } = await kit();
    await expect(service.open(asked(service, { key }), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ name: "CallRefused", why });
  });

  it("tells a key that works from one that does not", async () => {
    const { service } = await kit();
    expect(await service.checkKey(STAND_IN_KEYS.good, AbortSignal.timeout(5_000))).toEqual({ ok: true });
    expect(await service.checkKey("a-wrong-key", AbortSignal.timeout(5_000))).toMatchObject({ ok: false, reason: "refused" });
  });

  it.each([["the line drops", "network", "drop"], ["the service gives up", "service", "giveUp"]] as const)("ends when %s, and takes everything after it quietly", async (_what, why, how) => {
    const { standIn, service } = await kit();
    const { line, remote, of, sees, events } = await call({ standIn, service });
    remote[how]();
    await sees(() => of("closed")).toEqual([expect.objectContaining({ why })]);
    line.sound(new Uint8Array(320));
    line.say({ kind: "line", full: "Hello.", gist: "Hello.", when: "at-a-pause" });
    line.typedInChat(typed("Anyone?"));
    line.note("Nothing.");
    line.took("fc_1", "new-work");
    line.close();
    expect(events.at(-1)!.type).toBe("closed");
  });

  it("ends when it is hung up, without a reason", async () => {
    const { standIn, service } = await kit();
    const { line, of, sees } = await call({ standIn, service });
    line.close();
    await sees(() => of("closed")).toEqual([expect.objectContaining({ why: "done" })]);
    expect(of("closed")[0]).not.toHaveProperty("detail");
  });

  it.runIf(id !== "openai")("passes on that the person asked to hang up", async () => {
    const { standIn, service } = await kit();
    const { remote, of, sees } = await call({ standIn, service });
    remote.person("bye now", "hang-up");
    await sees(() => of("hang-up-asked").length).toBe(1);
  });

  it("tells a service that can't be reached", async () => {
    const { standIn, service } = await kit();
    await standIn.stop();
    await expect(service.open(asked(service), () => {}, AbortSignal.timeout(20_000))).rejects.toMatchObject({ why: "network" });
    expect(await service.checkKey(STAND_IN_KEYS.good, AbortSignal.timeout(5_000))).toEqual({ ok: false, reason: "unreachable" });
  });
});
