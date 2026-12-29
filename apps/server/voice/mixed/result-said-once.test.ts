import { afterAll, describe, expect, it, vi } from "vite-plus/test";

import type { CallFrame } from "../../../../packages/shared/voice-call.ts";
import type { Message, StoreChange } from "../../store.ts";
import type { CallDeps } from "../call-deps.ts";
import type { CallService } from "../contract.ts";
import { CallController } from "../controller.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn } from "../stand-in/dictation.ts";
import { speakerStandIn, thinkerStandIn, type Step } from "../stand-in/parts.ts";
import type { Thinker } from "../thinking/contract.ts";
import "../../server-line-packs.ts";
import { openMixedCall } from "./mixed-call.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";

const FALCON = "The Falcon is the lightest.", HERON = "The Heron is the cheapest.";
const RESULTS = [FALCON, HERON];
const LONG_ANSWER = "It is still going on and I am comparing the weight and the price and the screen of every laptop on the list.";
const TOLD_TO_TELL = "[Report from your own work]";
const HEARD_NOTHING_OF = /heard nothing of this part: "([^"]*)"/g;
const NOT_HEARD_YET = "has not heard the following result yet";
const HAND_OVER_NOTHING: Step = { call: "delegate" };
const KEEP_QUIET: Step = { call: "keep_quiet" };
const LOOK_UP = { call: "check_on_work" };
const FRAME_MS = 20;
const LOUD = new Uint8Array(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = new Uint8Array(FRAME_MS * 32);
const NOISE_MS = 700, SENTENCE_MS = 600;
const SAID_WITHIN_MS = 10_000;
const SCENARIOS_AT_ONCE = 27;
vi.setConfig({ maxConcurrency: SCENARIOS_AT_ONCE });
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const until = (isSo: () => boolean) => vi.waitFor(() => { if (!isSo()) throw new Error(`waited in vain for ${isSo}`); }, { timeout: 15_000, interval: 5 });

const stops: Array<() => Promise<unknown> | void> = [];
afterAll(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

type Tells = (results: string) => Step[];
interface Scene {
  hears: "deepgram" | "groq";
  whenToldToTell?: Tells[];
  whenThePersonSays?: Record<string, Step[]>;
  thinksForMs?: number;
  voiceStartsAfterMs?: number;
  saysAgainWhenAsked?: boolean;
  looksUpForMs?: number;
  breaksOffInItsFirstLookUp?: boolean;
}

function thinkerThatTellsWhatItKnows({ whenToldToTell = [], whenThePersonSays = {}, thinksForMs = 1_000, saysAgainWhenAsked = false, breaksOffInItsFirstLookUp = false }: Scene) {
  const standIn = thinkerStandIn({ firstTextMs: thinksForMs });
  const known = new Set<string>(), told = new Set<string>();
  const toldToTell: string[] = [];
  let breaksOff = breaksOffInItsFirstLookUp;
  const thinker: Thinker = {
    async open(input, signal) {
      const line = await standIn.open(input, signal);
      return {
        close: () => line.close(),
        async reply(asked, on, stopped) {
          for (const result of RESULTS) if (asked.includes(result)) known.add(result);
          for (const [, unheard] of asked.matchAll(HEARD_NOTHING_OF)) for (const result of RESULTS) if (unheard!.includes(result)) told.delete(result);
          for (const part of asked.split("\n\n")) if (part.includes(NOT_HEARD_YET)) for (const result of RESULTS) if (part.includes(result)) told.delete(result);
          const said = asked.split("\n\n").at(-1)!, results = [...known].filter((result) => saysAgainWhenAsked || !told.has(result));
          const tells: Tells = said.startsWith(TOLD_TO_TELL) ? whenToldToTell[toldToTell.push(said) - 1] ?? ((all) => [all]) : () => whenThePersonSays[said] ?? ["All right."];
          const steps = tells(results.join(" "));
          standIn.script = [steps];
          const remembersWhatItTold = () => { for (const result of RESULTS) if (steps.some((step) => typeof step === "string" && step.includes(result))) told.add(result); };
          const brokenOff = new AbortController();
          await line.reply(asked, (event) => {
            on(event);
            if (!breaksOff || event.type !== "tool" || event.name !== LOOK_UP.call) return;
            breaksOff = false;
            remembersWhatItTold();
            brokenOff.abort(new Error("the AI broke off"));
          }, AbortSignal.any([stopped, brokenOff.signal]));
          remembersWhatItTold();
        },
      };
    },
  };
  return { thinker, toldToTell, heardThePersonSay: (words: string) => standIn.asked.some((asked) => asked.split("\n\n").at(-1) === words) };
}

async function onACallWithAJob(scene: Scene) {
  const hearing = await startDictationStandIn();
  stops.push(() => hearing.stop());
  const hears = createDictationServices({
    ownServer: () => ({ url: "", model: "" }), env: { TAKO_DICTATION_API: hearing.url }, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } },
  }).find(({ id }) => id === scene.hears)!;
  const speaker = speakerStandIn({ firstSoundMs: scene.voiceStartsAfterMs ?? 300 });
  const { thinker, toldToTell, heardThePersonSay } = thinkerThatTellsWhatItKnows({
    ...scene, whenThePersonSays: { "compare the laptops": [{ call: "delegate", args: { request: "Compare the laptops" } }, "I'm on it."], ...scene.whenThePersonSays },
  });
  const service: CallService = {
    id: "elevenlabs", sound: "relay", saysResults: "own-words", outputRate: SPOKEN_RATE, tellsSilence: true, models: {},
    acts: () => ({ pause: true, words: true }), languages: () => "auto", speeds: () => ({ kind: "range", min: 0.5, max: 2, step: 0.05 }), voices: async () => [], checkKey: async () => ({ ok: true }),
    open: ({ key, ...call }, on, signal) => openMixedCall({ hears: { service: hears, key: STAND_IN_KEYS.good }, thinks: thinker, speaks: { service: speaker, key } }, call, on, signal),
  };
  const listeners = new Set<(change: StoreChange) => void>(), jobs: string[] = [];
  const deps: CallDeps = {
    store: { onChange: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
    send: async ({ text }) => ({ kind: "started", messageId: `job-${jobs.push(text)}` }),
    respond: async () => ({ ok: true }), queued: () => false, hasMovedAway: () => false, waitsForAnotherBot: () => false, signedIn: () => true, personKey: () => undefined, activity: () => "idle", broadcast: () => {},
    service: () => ({ service, key: "speaking-key" }),
    settings: () => ({ readTypedReplies: true, idleMinutes: 5 }),
    voice: () => ({ voice: "ada", speed: 1, language: "en", picks: {}, pause: "eager", words: [] }),
    opening: () => ({ instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], likely: [] }), language: () => "en",
    lookUp: async () => {
      await wait(scene.looksUpForMs ?? 0);
      return "Work is going on.";
    }, speakable: (text) => [text], gist: async (_bot, answer) => answer, writeTask: async () => null, ownWorkMeant: () => false, otherBots: () => [], stopBot: async () => false,
    callEnded: () => {}, words: { put: () => {} }, recordCall: () => {}, log: () => {},
  };
  const controller = new CallController(deps);
  stops.push(() => controller.shutdown());
  const { call } = await controller.start({ auth: { kind: "loopback", scopes: ["admin", "client"] }, botId: "bot", botName: "Ada", threadId: "chat", client: "desktop" }) as { call: { callId: string } };
  const frames: CallFrame[] = [];
  const page = controller.soundOf(call.callId, { kind: "loopback", scopes: ["admin", "client"] })!({ tell: (frame) => { frames.push(frame); }, sound: () => {}, close: () => {} });

  const microphone = { isLoud: false }, begun = performance.now();
  let sent = 0;
  const speaking = setInterval(() => {
    for (; sent * FRAME_MS <= performance.now() - begun; sent += 1) page.sound(microphone.isLoud ? LOUD : QUIET);
  }, 5);
  stops.push(() => clearInterval(speaking));
  const isLoudFor = async (ms: number) => {
    microphone.isLoud = true;
    await wait(ms);
    microphone.isLoud = false;
  };
  const personSays = (words: string) => {
    hearing.script.push(words);
    return isLoudFor(SENTENCE_MS);
  };
  const heardFromTheVoice = () => {
    const turns = new Map(frames.flatMap((frame) => frame.type === "words" && frame.who === "bot" && frame.final ? [[frame.id, frame.text]] : []));
    return [...turns.values()].join(" ");
  };
  const lands = (text: string) => {
    const message = { id: `result-${text}`, role: "bot", kind: "text", text, requestMessageId: "job-1", turnTerminal: true } as unknown as Message;
    for (const listener of listeners) listener({ type: "message", threadId: "chat", message });
  };

  void personSays("compare the laptops");
  await until(() => jobs.length === 1);
  await until(() => heardFromTheVoice().includes("I'm on it."));
  await wait(1_500);
  const before = frames.length;
  return {
    speaker, personSays, lands, heardFromTheVoice, heardThePersonSay,
    makesANoise: () => { hearing.script.push(""); return isLoudFor(NOISE_MS); },
    isToldToTell: (times: number) => until(() => toldToTell.length >= times),
    wasCutWhileHeard: () => frames.slice(before).some(({ type }) => type === "stop"),
    saidOf: (result: string) => {
      const times = heardFromTheVoice().split(result).length - 1;
      return times === 0 ? "never" : times === 1 ? "once" : `${times} times`;
    },
  };
}

describe.concurrent.each(["deepgram", "groq"] as const)("a result on a call through a preset that hears through %s is said exactly once within ten seconds", { timeout: 60_000 }, (hears) => {
  it("when nothing gets in its way", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears });
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when one noise without words comes before it is heard", async () => {
    const { lands, makesANoise, isToldToTell, saidOf } = await onACallWithAJob({ hears });
    lands(FALCON);
    await isToldToTell(1);
    await makesANoise();
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when two noises without words come before it is heard", async () => {
    const { lands, makesANoise, isToldToTell, saidOf } = await onACallWithAJob({ hears });
    lands(FALCON);
    await isToldToTell(1);
    await makesANoise();
    if (hears === "groq") await isToldToTell(2);
    else await wait(300);
    await makesANoise();
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when a noise without words is there as it lands, and another follows", async () => {
    const { lands, makesANoise, isToldToTell, saidOf } = await onACallWithAJob({ hears });
    const noise = makesANoise();
    await wait(300);
    lands(FALCON);
    await noise;
    await isToldToTell(1);
    await makesANoise();
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the person says something twice before it is heard", async () => {
    const { lands, personSays, isToldToTell, saidOf } = await onACallWithAJob({ hears });
    lands(FALCON);
    await isToldToTell(1);
    await personSays("one moment");
    await isToldToTell(2);
    await personSays("go ahead");
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when another one lands just after it", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears });
    lands(FALCON);
    await wait(200);
    lands(HERON);
    await wait(SAID_WITHIN_MS);
    expect([saidOf(FALCON), saidOf(HERON)]).toEqual(["once", "once"]);
  });

  it("when another one lands just after it while a hand-over of nothing is open", async () => {
    const { lands, personSays, heardThePersonSay, saidOf } = await onACallWithAJob({ hears, thinksForMs: 0, whenThePersonSays: { hm: [LOOK_UP, HAND_OVER_NOTHING] } });
    void personSays("hm");
    await until(() => heardThePersonSay("hm"));
    lands(FALCON);
    await wait(200);
    lands(HERON);
    await wait(SAID_WITHIN_MS);
    expect([saidOf(FALCON), saidOf(HERON)]).toEqual(["once", "once"]);
  });

  it("when the voice says that it is on a new job as the result lands", async () => {
    const { lands, personSays, heardThePersonSay, heardFromTheVoice, saidOf } = await onACallWithAJob({ hears, thinksForMs: 0, whenThePersonSays: { "and the tablets": [HAND_OVER_NOTHING, "I'm on the tablets too."] } });
    void personSays("and the tablets");
    await until(() => heardThePersonSay("and the tablets"));
    await wait(350);
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(heardFromTheVoice()).toContain("I'm on the tablets too.");
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the voice looks things up one after the other as it lands", async () => {
    const { lands, personSays, heardThePersonSay, saidOf } = await onACallWithAJob({ hears, whenThePersonSays: { "how far is it": [LOOK_UP, LOOK_UP, LOOK_UP, "Still at it."] }, whenToldToTell: [(results) => [LOOK_UP, LOOK_UP, results]] });
    void personSays("how far is it");
    await until(() => heardThePersonSay("how far is it"));
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the voice hands over nothing instead of telling it", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears, whenToldToTell: [() => [HAND_OVER_NOTHING]] });
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the voice hands over nothing twice in a row instead of telling it", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears, whenToldToTell: [() => [HAND_OVER_NOTHING], () => [HAND_OVER_NOTHING]] });
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when it lands while the person asks for it and the answer tells it", async () => {
    const { lands, personSays, saidOf } = await onACallWithAJob({ hears, whenThePersonSays: { "is it back": [`Yes. ${FALCON}`] } });
    const asking = personSays("is it back");
    await wait(300);
    lands(FALCON);
    await asking;
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the person asks for it before it is heard and the answer tells it", async () => {
    const { lands, personSays, isToldToTell, saidOf } = await onACallWithAJob({ hears, whenThePersonSays: { "is it back": [`Yes. ${FALCON}`] } });
    lands(FALCON);
    await isToldToTell(1);
    await personSays("is it back");
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when it lands while the voice speaks, and the person talks over that and asks for it", async () => {
    const { lands, personSays, speaker, saidOf } = await onACallWithAJob({ hears, whenThePersonSays: { "how is it going": [LONG_ANSWER], "is it back": [`Yes. ${FALCON}`] } });
    void personSays("how is it going");
    await until(() => speaker.asked.at(-1)!.text === LONG_ANSWER);
    await wait(800);
    lands(FALCON);
    await wait(300);
    await personSays("is it back");
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it.each([["hands over nothing", HAND_OVER_NOTHING], ["keeps quiet", KEEP_QUIET]])("when two wait and the voice %s once", async (_does, step) => {
    const { lands, personSays, saidOf } = await onACallWithAJob({ hears, whenToldToTell: [() => [step]] });
    const talking = personSays("one moment");
    await wait(200);
    lands(FALCON);
    lands(HERON);
    await talking;
    await wait(SAID_WITHIN_MS);
    expect([saidOf(FALCON), saidOf(HERON)]).toEqual(["once", "once"]);
  });

  it("when another one lands just after it and the voice hands over nothing twice", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears, whenToldToTell: [() => [HAND_OVER_NOTHING], () => [HAND_OVER_NOTHING]] });
    lands(FALCON);
    await wait(200);
    lands(HERON);
    await wait(SAID_WITHIN_MS);
    expect([saidOf(FALCON), saidOf(HERON)]).toEqual(["once", "once"]);
  });

  it("when the voice gives no sound for it once", async () => {
    const { lands, speaker, saidOf } = await onACallWithAJob({ hears });
    speaker.givesNoSoundNext = true;
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the AI has written it and breaks off in a look-up before the first sound", async () => {
    const { lands, saidOf } = await onACallWithAJob({ hears, voiceStartsAfterMs: 1_200, looksUpForMs: 500, breaksOffInItsFirstLookUp: true, whenToldToTell: [(results) => [results, LOOK_UP]] });
    lands(FALCON);
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it("when the person starts to speak while the voice gets ready to say it", async () => {
    const { lands, personSays, speaker, saidOf } = await onACallWithAJob({ hears, voiceStartsAfterMs: 1_200 });
    lands(FALCON);
    await until(() => speaker.asked.at(-1)!.text === FALCON);
    await personSays("one moment");
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe("once");
  });

  it.each([-40, 0, 40])("or cut while it is heard, when the words of the person cross its first sound by about %i ms", async (crossesByMs) => {
    const recognisedAfterMs = hears === "groq" ? 500 : 110, voiceStartsAfterMs = 900;
    const { lands, personSays, speaker, saidOf, wasCutWhileHeard } = await onACallWithAJob({ hears, voiceStartsAfterMs });
    lands(FALCON);
    await until(() => speaker.asked.at(-1)!.text === FALCON);
    await wait(voiceStartsAfterMs - recognisedAfterMs + crossesByMs);
    await personSays("one moment");
    await wait(SAID_WITHIN_MS);
    expect(saidOf(FALCON)).toBe(wasCutWhileHeard() ? "never" : "once");
  });

  describe.each([["heeds that it has told it", false], ["says it whenever it is asked", true]])("by a voice that %s", (_which, saysAgainWhenAsked) => {
    it("when it hands over nothing right after it, and needs a second to start", async () => {
      const { lands, saidOf } = await onACallWithAJob({ hears, saysAgainWhenAsked, voiceStartsAfterMs: 1_200, whenToldToTell: [(results) => [results, HAND_OVER_NOTHING]] });
      lands(FALCON);
      await wait(SAID_WITHIN_MS);
      expect(saidOf(FALCON)).toBe("once");
    });

    it("when it chooses to keep quiet right after it", async () => {
      const { lands, saidOf } = await onACallWithAJob({ hears, saysAgainWhenAsked, whenToldToTell: [(results) => [results, KEEP_QUIET]] });
      lands(FALCON);
      await wait(SAID_WITHIN_MS);
      expect(saidOf(FALCON)).toBe("once");
    });
  });
});
