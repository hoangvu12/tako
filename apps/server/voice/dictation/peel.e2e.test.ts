import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { LocalShelf, PEEL } from "../../local-voice/shelf.ts";
import { createVoiceProcess, type VoiceProcess } from "../../local-voice/voice-process.ts";
import type { ServiceEvent } from "../contract.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import { openMixedCall } from "../mixed/mixed-call.ts";
import { speakerStandIn, thinkerStandIn } from "../stand-in/parts.ts";
import type { DictationEvent, DictationService } from "./contract.ts";
import { createDictationServices } from "./registry.ts";
import "../../server-line-packs.ts";

const RECORDING = "https://raw.githubusercontent.com/hoangvu12/tako-hear/df182bcbe252666d00f0a353a92bb37ab5088dbb/test/recordings/english.wav";
const WAV_HEADER = 44, BYTES_A_SECOND = 32_000, PIECE_MS = 100, PIECE_BYTES = BYTES_A_SECOND * PIECE_MS / 1000;
const SECOND_HALF_STARTS_AT = 7.9;
const SAID = "ask not what your country can do for you", SAID_LAST = "what you can do for your country";
const silence = (seconds: number) => Buffer.alloc(BYTES_A_SECOND * seconds);
const plain = (text: string) => text.toLowerCase().replace(/[^a-z ]/g, "");

describe.skipIf(!process.env.TAKO_REAL_HEARING)("Peel's real model, in a folder with a Vietnamese name", { timeout: 120_000 }, () => {
  let dir: string, voice: VoiceProcess, peel: DictationService, recording: Buffer;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "tako-Nguyễn Thị Ánh-"));
    const shelf = new LocalShelf({ dir });
    await shelf.download(PEEL.id);
    recording = Buffer.from(await (await fetch(RECORDING)).arrayBuffer()).subarray(WAV_HEADER);
    voice = createVoiceProcess({ modelDir: dir, hearsWith: "peel", log: (line) => console.log(line) });
    peel = createDictationServices({ ownServer: () => ({ url: "", model: "" }), hearing: { engine: voice, peel: voice, shelf } }).find(({ id }) => id === "local")!.withModel!(PEEL.id);
  }, 300_000);

  afterAll(async () => {
    await voice?.stop();
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  });

  async function hear(sound: Buffer, vocabulary: readonly string[] = []): Promise<string> {
    const events: DictationEvent[] = [];
    const line = await peel.open({ key: "", language: "en", vocabulary, personWroteWords: false }, (event) => events.push(event), new AbortController().signal);
    line.sound(sound);
    line.finish();
    await expect.poll(() => events.at(-1)?.type, { timeout: 60_000, interval: 10 }).toBe("done");
    const { text } = events.at(-1) as Extract<DictationEvent, { type: "done" }>;
    console.log(`heard: "${text}"`);
    return text;
  }

  it("writes down a recording, with and without words to know", async () => {
    await peel.tryOut!({ key: "", language: "en", vocabulary: [], personWroteWords: false }, new AbortController().signal);
    expect(plain(await hear(recording))).toContain(SAID);
    expect(plain(await hear(recording, ["Nguyễn Thị Ánh", "GPT-5", "2026"]))).toContain(SAID);
  });

  it("loses nothing of speech that goes on for longer than it hears at once", async () => {
    const withoutAPause = Buffer.concat(Array(4).fill(recording));
    for (let at = 0; at < withoutAPause.length; at += 2) withoutAPause.writeInt16LE(Math.max(-32_768, Math.min(32_767, withoutAPause.readInt16LE(at) + (at % 4 ? 700 : -700))), at);
    expect(plain(await hear(withoutAPause)).split("your country can do for you")).toHaveLength(5);
  });

  it("hears two sentences with a pause between them as two turns of a call", async () => {
    const thinker = thinkerStandIn(), events: Array<ServiceEvent & { at: number }> = [];
    const call = await openMixedCall(
      { hears: { service: peel, key: "" }, thinks: thinker, speaks: { service: speakerStandIn(), key: "" } },
      { voice: "ada", speed: 1, language: "en", likely: ["en"], instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], pause: "patient", words: [] },
      (event) => events.push({ ...event, at: performance.now() }), new AbortController().signal,
    );
    const sound = Buffer.concat([recording, silence(3), recording.subarray(SECOND_HALF_STARTS_AT * BYTES_A_SECOND), silence(3)]);
    for (let at = 0; at < sound.length; at += PIECE_BYTES) {
      call.sound(sound.subarray(at, at + PIECE_BYTES));
      await sleep(PIECE_MS);
    }
    await expect.poll(() => thinker.asked.length, { timeout: 30_000 }).toBe(2);
    await call.close();
    console.log(`asked: ${JSON.stringify(thinker.asked)}`);
    for (const event of events) if (event.type.startsWith("person")) console.log(Math.round(event.at - events[0]!.at), JSON.stringify(event));
    expect(plain(thinker.asked[0]!)).toContain(SAID);
    expect(plain(thinker.asked[1]!)).toContain(SAID_LAST);
    expect(plain(thinker.asked[1]!)).not.toContain(SAID);
  });
});
