import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it as test, vi, type ExpectStatic, type TestAPI } from "vite-plus/test";

import type { VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import { setMode } from "../../testing/permission-mode.ts";
import { addOwnAgent } from "../stand-in/elevenlabs.ts";
import { ON_IT } from "../stand-in/call.ts";
import type { XaiStandInCall } from "../stand-in/xai.ts";
import { joinSound } from "../stand-in/page.ts";
import { COMPARISON, KEY_FACTS, OFFER, RESULT_ASKED_AGAIN_AND_PLAYED_MS, RESULT_HEARD_WITHIN_MS, SPOKEN_ONLY, STEP_FIRST, STEERED_TURN_SETTLES_MS, WRITTEN, pause, startHomeServer, timesHeard } from "./home-server.ts";

const SHORT_QUESTION_MS = 400;
type Through = VoiceServiceId | "an own agent at ElevenLabs";
type Part = "result-said-once" | "result-that-waits" | "hand-overs" | "along-a-job";

const serviceOf = (through: Through): VoiceServiceId => through === "an own agent at ElevenLabs" ? "elevenlabs" : through;
const CASES_AT_ONCE = 10;
vi.setConfig({ maxConcurrency: CASES_AT_ONCE });

async function startCase(through: Through, expect: ExpectStatic) {
  const server = await startHomeServer();
  const { base, chatOf, elevenLabs, request, saveKeys, settle, standIns, workIsDone } = server;
  const id = serviceOf(through), own = through === "an own agent at ElevenLabs" ? addOwnAgent(elevenLabs.account, "Night desk") : undefined;
  let hangUp = async () => {};
  const working = async (engine: "works" | "writes" | "speaks" | "leaves" | "asks" = "works") => {
    await saveKeys();
    await settle({ callService: id });
    if (id === "elevenlabs") await request("PUT", "/api/voice/elevenlabs/agent", own ? { whose: "own", id: own } : { whose: "tako" });
    const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string; threadId: string } };
    await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: engine, model: "claude-fake" } });
    const opening = standIns[id].nextCall();
    const { call: { callId } } = (await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...(id === "openai" ? { offer: OFFER } : {}) })).body;
    const page = await joinSound(base, callId), remote = await opening;
    hangUp = async () => { await request("POST", "/api/voice/call/end", { callId }); page.socket.close(); };
    const isBusy = async () => (await request("GET", "/api/bots")).body.bots.find((one: { id: string }) => one.id === bot.id).busy === true;
    const jobs = async () => (await chatOf(bot.threadId)).filter(({ role }) => role === "user").length;
    remote.person("compare the laptops", { delegate: "Compare the Falcon and the Heron." });
    await expect.poll(isBusy, { timeout: 20_000 }).toBe(true);
    expect(await jobs()).toBe(1);
    const isQuiet = async () => {
      await expect.poll(() => remote.talking, { timeout: 10_000 }).toBe(false);
      await pause(1_500);
    };
    const finishes = async () => {
      writeFileSync(workIsDone, "");
      await expect.poll(async () => (await chatOf(bot.threadId)).some(({ text }) => text === COMPARISON), { timeout: 20_000 }).toBe(true);
    };
    const goesOn = async () => {
      const next = standIns[id].nextCall();
      await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", callId, ...(id === "openai" ? { offer: OFFER } : {}) });
      const again = await joinSound(base, callId);
      hangUp = async () => { await request("POST", "/api/voice/call/end", { callId }); again.socket.close(); };
      return next;
    };
    const transcript = async () => (await request("GET", `/api/voice/call/${callId}/words?threadId=${bot.threadId}`, undefined, { origin: base, "sec-fetch-site": "same-origin" })).body.turns as Array<{ who: string; text: string; notHeard?: true }>;
    const timesOnThePage = (result: string) => [...new Map(page.of("words").filter(({ who }) => who === "bot").map(({ id: turn, text }) => [turn, text])).values()].join(" ").split(result).length - 1;
    return { remote, page, isBusy, jobs, isQuiet, finishes, goesOn, transcript, timesOnThePage, chat: () => chatOf(bot.threadId), hangUp: () => hangUp() };
  };
  const end = async () => {
    writeFileSync(workIsDone, "");
    await hangUp();
    await server.stop();
  };
  return { ...server, working, end };
}
type Case = Awaited<ReturnType<typeof startCase>>;
const it = test as TestAPI<Case>;

let lastStart: Promise<unknown> = Promise.resolve();
function oneAtATime<Started>(start: () => Promise<Started>): Promise<Started> {
  const started = lastStart.then(start);
  lastStart = started.catch(() => {});
  return started;
}

export const staysInStep = (service: Through, ...parts: [Part, ...Part[]]) => describe.skipIf(process.platform === "win32")("the voice services on the home server", { concurrent: true }, () => {
  describe.each([service])("stays in step with the bot on a call through %s", (through) => {
    const id = serviceOf(through);
    const canLookUp = id !== "openai" && through !== "an own agent at ElevenLabs";
    beforeEach<Case>(async (context) => { Object.assign(context, await oneAtATime(() => startCase(through, context.expect))); }, 120_000);
    afterEach<Case>(({ end }) => end?.(), 60_000);

    const testsOf: Record<Part, () => void> = {
      "result-said-once": () => {
        it("knows a result that lands while the person talks, and still has it after it was talked over", async ({ expect, working }) => {
          const { remote, jobs, isQuiet, finishes } = await working();
          await isQuiet();
          remote.startTalking();
          await finishes();
          await remote.learns("The Falcon weighs less");
          expect(remote.personTalking).toBe(true);
          remote.finishTalking("so which one is it", { say: "The Falcon weighs less, and it costs", seconds: 8 });
          await expect.poll(() => remote.talking, { timeout: 5_000 }).toBe(true);
          await pause(500);
          remote.person("the bot has answered already, don't you see it");
          if (canLookUp) {
            expect(await remote.looksUp("session_search", { query: "Falcon Heron" })).toContain("The [Falcon] weighs less than the [Heron] and costs a little more.");
            expect(await remote.looksUp()).toMatch(/^This chat: not working right now\..*The last result came/s);
          }
          await pause(5_000);
          for (const told of [remote.toldQuietly, remote.askedToSay]) expect(told.filter((text) => text.includes("The Falcon weighs less")).length).toBeLessThanOrEqual(1);
          expect(timesHeard(remote, COMPARISON)).toBe(1);
          expect(await jobs()).toBe(1);
        }, 60_000);

        it.for([["come one by one", "one by one", 1_500, false], ["overlap without a gap and never stop", "overlapping", 0, false], ["overlap and stop as the result lands", "overlapping", 0, true]] as const)("says a result aloud once, within five seconds in which the app responds, when the empty hand-overs of a muted voice %s", { timeout: 60_000 }, async ([_when, how, thinksForMs, stopAsItLands], { expect, working, callLog, respondingMsUntil }) => {
          const { remote, page, isQuiet, finishes, timesOnThePage } = await working();
          await isQuiet();
          remote.thinksForMs = thinksForMs;
          const microphone = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100), voice = remote.keepsHandingOverNothing(how);
          try {
            await pause(2_000);
            expect(timesOnThePage(COMPARISON)).toBe(0);
            if (how === "overlapping") expect(voice.gaps).toBe(0);
            const soundBefore = page.soundBytes(), logged = callLog().length;
            await finishes();
            if (how === "overlapping") expect(voice.gaps).toBe(0);
            if (stopAsItLands) voice.stop();
            const waitedMs = await respondingMsUntil(() => timesOnThePage(COMPARISON) > 0, RESULT_HEARD_WITHIN_MS);
            expect(timesOnThePage(COMPARISON), `not heard after ${waitedMs} ms; the call since the bot was let go:\n${callLog().slice(logged).join("\n")}`).toBe(1);
            const spoken = page.of("words").filter(({ who }) => who === "bot").map(({ text }) => text).join(" ");
            expect(spoken.indexOf(ON_IT)).toBeGreaterThanOrEqual(0);
            expect(spoken.indexOf(COMPARISON)).toBeGreaterThan(spoken.indexOf(ON_IT));
            if (id !== "openai") expect(page.soundBytes()).toBeGreaterThan(soundBefore);
            await pause(5_000);
            expect(timesOnThePage(COMPARISON)).toBe(1);
            expect(timesHeard(remote, COMPARISON)).toBe(1);
          } finally {
            clearInterval(microphone);
            voice.stop();
          }
        });
      },

      "result-that-waits": () => {
        it.runIf(id !== "openai")("says a result that has to wait once, and only when the person who talks for four seconds has finished", async ({ expect, working }) => {
          const { remote, isQuiet, finishes, timesOnThePage } = await working();
          await isQuiet();
          const voice = remote.keepsHandingOverNothing("overlapping");
          await pause(1_000);
          if (id !== "xai") remote.startTalking();
          const landing = finishes();
          await remote.learns("The Falcon weighs less");
          if (id === "xai") remote.startTalking();
          const requestsBefore = remote.askedToSay.length;
          voice.stop();
          await landing;
          await pause(4_000);
          expect(remote.personTalking).toBe(true);
          expect(timesHeard(remote, COMPARISON)).toBe(0);
          expect(remote.askedToSay).toHaveLength(requestsBefore);
          remote.finishTalking("and I also want to know what they cost");
          await expect.poll(() => timesOnThePage(COMPARISON), { timeout: 8_000 }).toBe(1);
          await pause(5_000);
          expect(timesHeard(remote, COMPARISON)).toBe(1);
        }, 60_000);

        it.runIf(id !== "openai")("asks once more for a result the voice stayed silent about, and does not take the next sentence for it", async ({ expect, working, workIsDone }) => {
          const { remote, isQuiet, transcript, hangUp: end } = await working("speaks");
          await isQuiet();
          remote.isQuietWhenNextAskedToSpeak();
          remote.person("hello", { say: "Hello." });
          writeFileSync(workIsDone, "");
          await remote.learns(SPOKEN_ONLY);
          await pause(RESULT_ASKED_AGAIN_AND_PLAYED_MS);
          remote.person("how is the weather", { say: "It is sunny." });
          await isQuiet();
          if (id !== "deepgram") await expect.poll(() => remote.askedToSay.length, { timeout: 10_000 }).toBe(2);
          await isQuiet();
          await pause(3_000);
          await end();
          expect((await transcript()).filter(({ notHeard }) => notHeard)).toEqual([]);
          expect(timesHeard(remote, SPOKEN_ONLY)).toBe(1);
          expect(remote.askedToSay.length).toBeLessThanOrEqual(2);
        }, 60_000);

        it.runIf(id !== "openai")("brings a result to the person that the voice ignored before it said something else by itself", async ({ expect, working, workIsDone }) => {
          const { remote, isQuiet, transcript, hangUp: end } = await working("speaks");
          await isQuiet();
          remote.ignoresTheNextTimeItIsAskedToSpeak();
          writeFileSync(workIsDone, "");
          await remote.learns(SPOKEN_ONLY);
          await pause(RESULT_ASKED_AGAIN_AND_PLAYED_MS);
          await isQuiet();
          remote.say("Are you still there?");
          await isQuiet();
          await end();
          expect({ heard: timesHeard(remote, SPOKEN_ONLY), notHeard: (await transcript()).filter(({ notHeard }) => notHeard).map(({ text }) => text) }).toEqual({ heard: 1, notHeard: [] });
        }, 60_000);

        it("keeps a result that nobody heard readable in the words of the call", async ({ expect, working, workIsDone }) => {
          const { remote, isQuiet, transcript, hangUp: end } = await working("speaks");
          await isQuiet();
          remote.startTalking();
          writeFileSync(workIsDone, "");
          await remote.learns(SPOKEN_ONLY);
          await end();
          await expect.poll(async () => (await transcript()).filter(({ notHeard }) => notHeard).map(({ text }) => text), { timeout: 5_000 }).toEqual([SPOKEN_ONLY]);
        }, 60_000);
      },

      "hand-overs": () => {
        it("knows a result at once that lands after three corrections, while the muted voice keeps handing over nothing", async ({ expect, working }) => {
          const { remote, page, isQuiet, finishes } = await working();
          await isQuiet();
          for (const words of ["only silver ones", "under a kilo", "and with two ports"]) {
            remote.person(words, { delegate: `The laptops: ${words}.` });
            await pause(1_000);
          }
          const muted = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100), voice = remote.keepsHandingOverNothing("overlapping");
          try {
            await pause(3_000);
            expect(remote.askedToSay).toEqual([]);
            await finishes();
            await remote.until(() => remote.knows.some((text) => text.includes("The Falcon weighs less")), STEERED_TURN_SETTLES_MS + 1_000);
            await expect.poll(() => timesHeard(remote, COMPARISON), { timeout: 8_000 }).toBe(1);
            await pause(4_000);
            expect(timesHeard(remote, COMPARISON)).toBe(1);
          } finally {
            clearInterval(muted);
            voice.stop();
          }
        }, 60_000);

        it("gives the bot no job for a greeting, whatever the voice hands over with it, and still takes the next request", async ({ expect, working }) => {
          const { remote, jobs, isQuiet } = await working();
          await isQuiet();
          const answered = remote.toolAnswers.size;
          remote.person("hello there", { delegate: "Check the leaderboard and what was installed." });
          await expect.poll(() => remote.toolAnswers.size, { timeout: 5_000 }).toBe(answered + 1);
          await pause(STEERED_TURN_SETTLES_MS);
          expect(await jobs()).toBe(1);
          expect([...remote.toolAnswers.values()].at(-1)).toMatch(id === "openai" ? /^Nothing was started/ : /^Nothing was started: the user greeted you.*Answer that yourself/);
          remote.person("only the ones that come in silver", { delegate: "Only laptops that come in silver." });
          await expect.poll(jobs, { timeout: 10_000 }).toBe(2);
        }, 60_000);

        it("gives the bot one job at most, says no more than its result and asks nobody to repeat when the voice hands over eight times while the microphone is muted", async ({ expect, working }) => {
          const { remote, page, jobs, isQuiet, finishes } = await working();
          await isQuiet();
          await finishes();
          await expect.poll(() => timesHeard(remote, COMPARISON), { timeout: RESULT_HEARD_WITHIN_MS }).toBe(1);
          await isQuiet();
          const said = remote.saidAloud.length, answers: string[] = [], muted = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100);
          try {
            expect(await remote.handsOverNothing()).toContain("Nothing was started");
            for (const wording of ["Compare the laptops.", "Look if the laptops are compared.", "Is the comparison back?", "Check the comparison.", "Ask for the comparison again.", "See which laptop won.", "Find the comparison.", "Read the comparison."]) {
              answers.push(await (id === "openai" ? remote.handsOverNothing() : remote.handsOver(wording)));
              await pause(700);
            }
            await pause(6_000);
          } finally {
            clearInterval(muted);
          }
          expect(answers.filter((answer) => answer.startsWith("Nothing was started")).length).toBeGreaterThanOrEqual(7);
          if (id !== "openai") expect(remote.saidAloud.length - said).toBeLessThanOrEqual(2);
          expect(remote.askedToSay.join(" ")).not.toMatch(/did not (hear|catch|understand)|again/i);
          expect(await jobs()).toBeLessThanOrEqual(2);
        }, 60_000);
      },

      "along-a-job": () => {
        it.runIf(id === "xai")("asks a few times for a result that is refused each time, and no more", async ({ expect, working }) => {
          const { remote, isQuiet, finishes } = await working();
          await isQuiet();
          const grok = remote as XaiStandInCall, before = grok.said("response.create").length, requests = () => grok.said("response.create").length - before;
          grok.answersRequests = "refuses";
          await finishes();
          await expect.poll(requests, { timeout: 15_000 }).toBe(5);
          await pause(5_000);
          expect(requests()).toBe(5);
          expect(timesHeard(remote, COMPARISON)).toBe(0);
          await remote.learns("The Falcon weighs less");
        }, 60_000);

        it.runIf(canLookUp)("says where a running job stands when it is asked about, and gives the bot nothing new", async ({ expect, working }) => {
          const { remote, jobs, isQuiet } = await working();
          await isQuiet();
          remote.person("is it done yet");
          expect(await remote.looksUp()).toMatch(/^This chat: working.*Last step.*compare.*No result has come back/s);
          await pause(1_500);
          expect(await jobs()).toBe(1);
          expect(remote.askedToSay).toEqual([]);
        }, 40_000);

        it("gives a result that waited when the line dropped to the next line, once", async ({ expect, working, workIsDone }) => {
          const { remote, isQuiet, goesOn, transcript } = await working("speaks");
          await isQuiet();
          remote.startTalking();
          writeFileSync(workIsDone, "");
          await remote.learns(SPOKEN_ONLY);
          remote.drop();
          await pause(500);
          const next = await goesOn();
          await next.learns(SPOKEN_ONLY);
          await expect.poll(() => timesHeard(next, SPOKEN_ONLY), { timeout: 10_000 }).toBe(1);
          await pause(3_000);
          expect(timesHeard(next, SPOKEN_ONLY)).toBe(1);
          expect((await transcript()).filter(({ notHeard }) => notHeard)).toEqual([]);
        }, 60_000);

        it("stops the bot on a stop said while it asks for permission", async ({ expect, working, base }) => {
          await setMode(base, "supervised");
          const { remote, isBusy, isQuiet, chat } = await working("asks");
          const card = async () => (await chat()).find((message) => message.card?.requestId)?.card;
          await expect.poll(card, { timeout: 20_000 }).toBeDefined();
          await isQuiet();
          remote.person("stop", { delegate: "stop" });
          await expect.poll(async () => (await chat()).filter(({ role }) => role === "user").map(({ text, via }) => [text, via]), { timeout: 5_000 }).toContainEqual(["stop", "call"]);
          await expect.poll(isBusy, { timeout: 3_000 }).toBe(false);
          expect(await card()).toMatchObject({ dismissed: true });
          await remote.asksToSay("I've stopped.");
          await isQuiet();
          expect(remote.askedToSay.join(" ")).not.toMatch(/I'm done|hello from fake acp/);
        }, 60_000);

        it("takes a correction into the running job, writes the full result in the chat and says its key facts", async ({ expect, working, steers, workIsDone }) => {
          const { remote, jobs, isQuiet, chat } = await working("writes");
          await isQuiet();
          remote.person("only the ones that come in silver", { delegate: "Only laptops that come in silver." });
          await expect.poll(() => existsSync(steers) ? readFileSync(steers, "utf8") : "", { timeout: 20_000 }).toMatch(/silver/);
          expect(readFileSync(steers, "utf8")).toMatch(/left for the user to do or decide.*say that first/);
          if (id === "openai") await remote.learns("nothing new started");
          else expect([...remote.toolAnswers.values()].at(-1)).toMatch(/work you are already doing.*never say that something new started/);
          expect(await jobs()).toBe(2);
          writeFileSync(workIsDone, "");
          await remote.asksToSay(id === "deepgram" || id === "openai" ? KEY_FACTS : "[Report from your own work]");
          await remote.learns(KEY_FACTS);
          await expect.poll(() => timesHeard(remote, KEY_FACTS), { timeout: RESULT_HEARD_WITHIN_MS }).toBe(1);
          expect(remote.knows.join(" ")).not.toContain(WRITTEN);
          expect((await chat()).filter(({ role, text }) => role === "bot" && [WRITTEN, KEY_FACTS].includes(text ?? "")).map(({ text, via }) => [text, via])).toEqual([[WRITTEN, undefined], [KEY_FACTS, "call"]]);
          if (canLookUp) expect(await remote.looksUp("session_search", { since: "today" })).toContain(WRITTEN);
        }, 60_000);

        it("says first what a long answer in the chat leaves for the person to do", async ({ expect, working, workIsDone }) => {
          const { remote, isQuiet } = await working("leaves");
          await isQuiet();
          writeFileSync(workIsDone, "");
          const asked = await remote.asksToSay(id === "deepgram" ? STEP_FIRST : "approve the login on your phone");
          if (id !== "deepgram") expect(id === "openai" ? remote.openingInstructions : asked).toContain("to do or decide comes first");
        }, 60_000);

        it.runIf(canLookUp)("keeps a wish for the call at every turn and on the next line, until the person takes it back", async ({ expect, working }) => {
          const WISH = "No talk while you work.", { remote, isQuiet, finishes, goesOn } = await working();
          await isQuiet();
          remote.person("no need to talk while you do that");
          expect(await remote.wishesFor(WISH, "quiet")).toContain(WISH);
          await isQuiet();
          const said = remote.saidAloud.length, asked = remote.toolAnswers.size;
          remote.person("only the ones that come in silver", { delegate: "Only laptops that come in silver." });
          await expect.poll(() => remote.toolAnswers.size, { timeout: 5_000 }).toBe(asked + 1);
          await isQuiet();
          expect(remote.saidAloud.slice(said)).toEqual([]);
          const reminders = () => remote.toldQuietly.filter((text) => text.includes(WISH)).length, before = reminders();
          remote.startTalking();
          await pause(SHORT_QUESTION_MS);
          remote.finishTalking("which one is lighter", { say: "The Falcon." });
          await isQuiet();
          expect([before > 0, reminders() - before]).toEqual([true, id === "deepgram" ? 0 : 1]);
          remote.drop();
          await pause(500);
          const next = await goesOn();
          await next.learns(WISH);
          await finishes();
          await next.learns("The Falcon weighs less");
          await expect.poll(() => next.askedToSay.length, { timeout: 10_000 }).toBe(1);
          await expect.poll(() => next.talking, { timeout: 10_000 }).toBe(false);
          next.person("you can talk again");
          expect(await next.wishesFor("")).toMatch(/^The user took back every wish/);
          await expect.poll(() => next.talking, { timeout: 10_000 }).toBe(false);
          next.person("compare them again", { delegate: "Compare the Falcon and the Heron again." });
          await expect.poll(() => next.saidAloud.at(-1), { timeout: 10_000 }).toBe(ON_IT);
        }, 90_000);
      },
    };
    for (const part of parts) testsOf[part]();
  });
});
