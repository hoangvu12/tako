import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import type { RunsOnPick } from "../../../../packages/shared/own-voices.ts";
import { KOKORO } from "../../local-voice/shelf.ts";
import { pipedPiecesFor, type Card } from "../stand-in/piped-program.ts";
import { startPiped } from "./piped-program.ts";
import { createPipedVoice, type PipedVoice } from "./piped-voice.ts";
import { createRunsOn, type SavedRunsOn } from "./runs-on.ts";

const PROGRAM = fileURLToPath(new URL("../stand-in/piped-program.ts", import.meta.url));
const TEXT = "The build is green.", WHOLE = Buffer.concat(pipedPiecesFor(TEXT));

let dir: string, tells: string;
const running: PipedVoice[] = [];
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "tako-piped-voice-"));
  tells = path.join(dir, "told.jsonl");
});
afterEach(async () => {
  await Promise.all(running.splice(0).map((one) => one.stop()));
  rmSync(dir, { recursive: true, force: true });
});

const told = (type: string): any[] => existsSync(tells) ? readFileSync(tells, "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((one) => one.type === type) : [];
const startedOn = () => told("started").map(({ on }) => on);

function voiceWith(card: Card, picked?: RunsOnPick, shelf = { bytesLeft: () => 0 }) {
  const onDisk: { now: SavedRunsOn } = { now: { picked } };
  const messages: string[] = [];
  const known = () => createRunsOn({ saved: { read: () => onDisk.now, write: (next) => { onDisk.now = next; } }, changed: () => {}, pickedGpuFailed: (how) => messages.push(how) });
  const runsOn = known();
  const voice = createPipedVoice({
    model: KOKORO, voiceList: "kokoro", voices: async () => [], own: { language: async () => undefined, find: async () => undefined }, runsOn, shelf, log: () => {},
    start: (on) => startPiped([process.execPath, PROGRAM, tells, card, on], { name: "Made-up", log: () => {} }),
    toSay: async (part, { language }) => [language, part],
  });
  running.push(voice);
  return { voice, runsOn, messages, afterARestart: known };
}

async function say(voice: PipedVoice, { text = TEXT, signal = AbortSignal.timeout(20_000) } = {}): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for await (const piece of voice.speak({ key: "", voice: "", speed: 1, language: "en", text, before: "" }, signal)) pieces.push(piece);
  return Buffer.concat(pieces);
}

describe("a voice whose program runs on the graphics card or the processor", { timeout: 30_000 }, () => {
  it("speaks on the card by itself, from one program for all sentences", async () => {
    const { voice, runsOn, afterARestart } = voiceWith("works");
    expect(runsOn.state()).toBeUndefined();
    for (let at = 0; at < 2; at += 1) expect((await say(voice)).equals(WHOLE)).toBe(true);
    expect(startedOn()).toEqual(["gpu"]);
    expect(runsOn.state()).toEqual({ choice: "open", picked: "automatic", now: "gpu", gpu: "Made-up Card" });
    expect(afterARestart().state()).toEqual(runsOn.state());
  });

  it("speaks on the processor and offers no choice where no card can be used", async () => {
    const { voice, runsOn, afterARestart } = voiceWith("none");
    for (let at = 0; at < 2; at += 1) expect((await say(voice)).equals(WHOLE)).toBe(true);
    expect(startedOn()).toEqual(["gpu"]);
    expect(runsOn.state()).toEqual({ choice: "none", why: "no-usable-gpu" });
    expect(afterARestart().wantsGpu()).toBe(true);
  });

  it.each(["does-not-start", "ends-the-program"] as const)("speaks on the processor, and says why, when the card %s", async (card) => {
    const { voice, runsOn } = voiceWith(card, "gpu");
    expect((await say(voice)).equals(WHOLE)).toBe(true);
    expect(runsOn.state()).toMatchObject({ choice: "open", picked: "gpu", now: "cpu", gpuFailed: "did-not-start" });
  });

  it("finishes the same sentence on the processor when the card stops in the middle, without saying a part twice", async () => {
    const { voice, runsOn } = voiceWith("ends-while-speaking");
    expect((await say(voice)).equals(WHOLE)).toBe(true);
    expect((await say(voice)).equals(WHOLE)).toBe(true);
    expect(startedOn()).toEqual(["gpu", "cpu"]);
    expect(runsOn.state()).toEqual({ choice: "open", picked: "automatic", now: "cpu", gpu: "Made-up Card", gpuFailed: "stopped-while-speaking" });
  });

  it("changes over with the next sentence when the person picks, and tries a card that failed again", async () => {
    const { voice, runsOn } = voiceWith("ends-while-speaking");
    await say(voice);
    runsOn.pick("cpu");
    expect(runsOn.state()).toEqual({ choice: "open", picked: "cpu", now: "cpu", gpu: "Made-up Card" });
    await say(voice);
    runsOn.pick("gpu");
    await say(voice);
    expect(startedOn()).toEqual(["gpu", "cpu", "gpu", "cpu"]);
  });

  it("tells the person once when the card they picked fails, again after a new pick, and never when nobody picked it", async () => {
    const picked = voiceWith("ends-while-speaking", "gpu"), unpicked = voiceWith("ends-while-speaking");
    for (let at = 0; at < 2; at += 1) await Promise.all([say(picked.voice), say(unpicked.voice)]);
    expect(picked.messages).toEqual(["stopped-while-speaking"]);
    picked.runsOn.pick("gpu");
    await say(picked.voice);
    expect(picked.messages).toEqual(["stopped-while-speaking", "stopped-while-speaking"]);
    expect(unpicked.messages).toEqual([]);
  });

  it("does not hold files that are gone against the card", async () => {
    const { voice, runsOn, messages } = voiceWith("works", "gpu", { bytesLeft: () => 5 });
    await expect(say(voice)).rejects.toThrow("its files are not all here");
    expect(startedOn()).toEqual([]);
    expect(runsOn.state()).toBeUndefined();
    expect(messages).toEqual([]);
  });

  it("does not hold a stop on purpose against the card", async () => {
    const { voice, runsOn, messages } = voiceWith("holds-the-rest", "gpu");
    const sound = voice.speak({ key: "", voice: "", speed: 1, language: "en", text: TEXT, before: "" }, new AbortController().signal);
    await sound.next();
    const rest = sound.next().then(() => "went on", (error: Error) => error.message);
    await voice.stop();
    expect(await rest).toBe("the program was stopped");
    expect(runsOn.state()).toEqual({ choice: "open", picked: "gpu", now: "gpu", gpu: "Made-up Card" });
    expect(messages).toEqual([]);
  });

  it("hands a text to the program as one request, whatever signs are in it", async () => {
    await say(voiceWith("works").voice, { text: "One\0speak\x1f2\x1ftwo." });
    expect(told("speak").map(({ fields }) => fields)).toEqual([["en", "One speak 2 two."]]);
  });

  it("tells the program to stop when the person talks over it", async () => {
    const { voice } = voiceWith("holds-the-rest"), stop = new AbortController();
    const sound = voice.speak({ key: "", voice: "", speed: 1, language: "en", text: TEXT, before: "" }, stop.signal);
    await sound.next();
    const waiting = sound.next().catch(() => "stopped");
    stop.abort();
    expect(await waiting).toBe("stopped");
    await expect.poll(() => told("stop").length).toBe(1);
  });

  it("says a long text whole, part after part", async () => {
    const text = Array.from({ length: 40 }, (_, at) => `Sentence number ${at} is here.`).join(" ");
    const sound = await say(voiceWith("works").voice, { text }), parts = told("speak").map(({ fields }) => fields[1] as string);
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.join(" ")).toBe(text);
    expect(sound.equals(Buffer.concat(parts.flatMap(pipedPiecesFor)))).toBe(true);
  });
});
