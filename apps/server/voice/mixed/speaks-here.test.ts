import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { ServiceEvent } from "../contract.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { createSpeakingServices } from "../speaking/registry.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { thinkerStandIn, voiceOnThisComputerStandIn, type Step } from "../stand-in/parts.ts";
import "../../server-line-packs.ts";
import { openMixedCall } from "./mixed-call.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";

const THREE = ["I am doing very well today.", "The sun is out over here.", "How has your own day been?"];
const PIECE_MS = 100;

let hearing: DictationStandIn;
const stops: Array<() => Promise<unknown> | void> = [];
beforeEach(async () => {
  hearing = await startDictationStandIn();
  stops.push(() => hearing.stop());
});
afterEach(async () => { for (const stop of stops.splice(0).reverse()) await stop(); });

async function call(script: Step[][]) {
  const thinker = thinkerStandIn(), here = voiceOnThisComputerStandIn({ makesASentenceInMs: 150 });
  thinker.script = script;
  const hears = createDictationServices({ ownServer: () => ({ url: "", model: "" }), env: { TAKO_DICTATION_API: hearing.url }, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } } }).find(({ id }) => id === "groq")!;
  const speaks = createSpeakingServices({}, { kokoro: here.engine, shelf: here.shelf, usedWithoutPick: () => "kokoro" }).find(({ id }) => id === "local")!;
  const events: ServiceEvent[] = [];
  const line = await openMixedCall(
    { hears: { service: hears, key: STAND_IN_KEYS.good }, thinks: thinker, speaks: { service: speaks, key: "", model: "kokoro" } },
    { voice: "", speed: 1, language: "en", likely: [], instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], pause: "eager", words: [] },
    (event) => events.push(event), AbortSignal.timeout(20_000),
  );
  stops.push(() => line.close());
  const of = <T extends ServiceEvent["type"]>(type: T) => events.filter((event): event is Extract<ServiceEvent, { type: T }> => event.type === type);
  const microphone = (level: number, ms: number) => {
    for (let sent = 0; sent < ms; sent += PIECE_MS) line.sound(new Uint8Array(Int16Array.from({ length: PIECE_MS * 16 }, (_, at) => Math.sin(at / 8) * level).buffer));
  };
  const startsTalking = (words: string) => { hearing.script.push(words); microphone(9_000, 600); };
  const isQuiet = () => microphone(0, 600);
  return {
    line, thinker, here, events, of, startsTalking, isQuiet,
    says: (words: string) => { startsTalking(words); isQuiet(); },
    talk: () => events.flatMap((event) => (event.type === "person-words" || event.type === "voice-words") && event.final ? [`${event.type === "person-words" ? "person" : "voice"}: ${event.text}`] : []),
    sees: <T>(look: () => T) => expect.poll(look, { timeout: 10_000, interval: 10 }),
  };
}

describe("a call through a preset of the person's own that speaks with the voice on this computer", () => {
  it("has the voice ready as the call opens, and speaks the answer sentence by sentence", async () => {
    const { says, sees, talk, of, here } = await call([[THREE.join(" ")]]);
    expect(here.warmed).toBe(1);
    says("how are you");
    await sees(talk).toEqual(["person: how are you", `voice: ${THREE.join(" ")}`]);
    expect(here.said).toEqual(THREE);
    expect(Buffer.concat(of("sound").map(({ pcm }) => pcm)).length).toBeGreaterThan(0);
  });

  it("goes silent when the person talks over it, and answers what was said instead", async () => {
    const { line, says, startsTalking, isQuiet, sees, talk, of, events, here } = await call([[THREE.join(" ")], ["All right."]]);
    says("how are you");
    await sees(() => of("sound").length).toBeGreaterThan(0);
    const { turnId } = of("voice-words").at(-1)!;
    startsTalking("stop");
    await sees(() => of("cut-off")).toHaveLength(1);
    const cut = events.findIndex(({ type }) => type === "cut-off");
    line.heard(turnId, 500, "I am doing");
    isQuiet();
    await sees(talk).toContain("voice: All right.");
    expect(events.slice(cut).filter((event) => event.type === "sound" && event.turnId === turnId)).toEqual([]);
    expect(here.said.at(-1)).toBe("All right.");
  });

  it("says a result that comes late once", async () => {
    const { line, says, sees, talk, of, here } = await call([["Comparing them now.", { call: "delegate", args: { request: "Compare three laptops" } }, "It is under way."], ["The Falcon is the lightest."]]);
    says("compare the three laptops");
    await sees(() => of("job")).toMatchObject([{ jobId: "call_1" }]);
    line.took("call_1", "new-work");
    line.say({ resultId: "r1", jobId: "call_1", kind: "result", full: "Falcon: 900 g.", gist: "", when: "at-a-pause" });
    await sees(talk).toEqual(["person: compare the three laptops", "voice: Comparing them now.", "voice: The Falcon is the lightest."]);
    expect(here.said).toEqual(["Comparing them now.", "The Falcon is the lightest."]);
    expect(of("told")).toMatchObject([{ resultIds: ["r1"] }]);
  });

  it("leaves nothing speaking, thinking or hearing after the hang-up, also in the middle of a sentence", async () => {
    const { line, says, sees, of, events, thinker, here } = await call([[THREE.join(" ")]]);
    says("how are you");
    await sees(() => of("sound").length).toBeGreaterThan(0);
    line.close();
    expect(events.at(-1)).toMatchObject({ type: "closed", why: "done" });
    await sees(() => [hearing.open, thinker.thinking, here.speaking]).toEqual([0, 0, 0]);
    const saidByThen = here.said.length;
    line.say({ kind: "line", full: "Too late.", gist: "", when: "now" });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(here.said).toHaveLength(saidByThen);
  });

  it("ends the call and names the download when the model was removed during the call", async () => {
    const { says, sees, talk, of, here } = await call([["Very well."], ["Still here."]]);
    says("how are you");
    await sees(talk).toContain("voice: Very well.");
    here.bytesMissing = 106_000_000;
    says("are you there");
    await sees(() => of("closed")).toMatchObject([{ why: "service", need: { kind: "download", model: "kokoro", bytes: 106_000_000 } }]);
  });
});
