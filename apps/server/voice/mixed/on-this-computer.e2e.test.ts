import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { CallFrame } from "../../../../packages/shared/voice-call.ts";
import type { AppConfig } from "../../config.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import { voiceHere } from "../../local-voice/host.ts";
import { ModelStore } from "../../local-voice/models.ts";
import { SPEAKING_PROGRAM_FILES } from "../../local-voice/phonon-files.ts";
import { LocalShelf } from "../../local-voice/shelf.ts";
import { createVoiceProcess } from "../../local-voice/voice-process.ts";
import type { RequestAuth } from "../../request-auth.ts";
import { CallController } from "../controller.ts";
import type { DictationEvent } from "../dictation/contract.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { createTinyAsrDictation } from "../dictation/tinyasr.ts";
import { modelUsedHere } from "../presets/models-here.ts";
import { needsToHearAndSpeak } from "../presets/needs.ts";
import { saysSamplesHere } from "../samples/on-computer.ts";
import { createVoiceSamples } from "../samples/samples.ts";
import { callMixOf, callSettingsFor } from "../settings.ts";
import { SPOKEN_RATE } from "../speaking/contract.ts";
import { phononOn } from "../speaking/phonon.ts";
import { createSpeakingServices } from "../speaking/registry.ts";
import { thinkerStandIn } from "../stand-in/parts.ts";
import { createMixedCalls } from "./service.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";

const RECORDING = "https://raw.githubusercontent.com/hoangvu12/tako-hear/df182bcbe252666d00f0a353a92bb37ab5088dbb/test/recordings/english.wav";
const WAV_HEADER = 44, HEARD_RATE = 16_000, PIECE_MS = 100, PIECE_BYTES = HEARD_RATE * 2 * PIECE_MS / 1000;
const ANSWER = "Good question. You have two meetings tomorrow morning.";
const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

function asHeard(spoken: Buffer): Buffer {
  const from = new Int16Array(spoken.buffer.slice(spoken.byteOffset, spoken.byteOffset + spoken.byteLength)), step = SPOKEN_RATE / HEARD_RATE;
  return Buffer.from(Int16Array.from({ length: Math.floor(from.length / step) }, (_, at) => from[Math.floor(at * step)]!).buffer);
}

describe.skipIf(!process.env.TAKO_REAL_CALL)("a call on the preset of this computer, on a new Tako in a folder with a Vietnamese name", { timeout: 180_000 }, () => {
  let dir: string, shelf: LocalShelf, models: ModelStore;
  const cfg: AppConfig = { voice: { callPreset: "computer" } };

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "tako-Nguyễn Thị Ánh-"));
    models = new ModelStore({ dir });
    shelf = new LocalShelf({ dir });
  });
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); });

  it("downloads what the preset asks for, hears a recording, speaks the answer and says a voice's sentence", async () => {
    const mix = callMixOf(cfg)!, bundle = () => voiceHere({ models, shelf, spoken: { ofCalls: "auto", ofTheApp: "en" }, runtimeWorks: true });
    const needs = needsToHearAndSpeak(mix, { isSetUp: () => true, bundle });
    const downloads = [...new Set(needs.flatMap((need) => (need.kind === "download" ? need.downloads : [])))];
    const asked = needs.reduce((sum, need) => (need.kind === "download" ? sum + need.bytes : sum), 0);
    console.log(`asks for ${downloads.join(" and ")}, ${(asked / 1e6).toFixed(1)} MB`);
    expect(downloads).toEqual(["tinyasr-en-es-it-pt", SPEAKING_PROGRAM_FILES.length ? "phonon" : "kokoro"]);
    await Promise.all(downloads.map((id) => shelf.download(id)));
    expect(needsToHearAndSpeak(mix, { isSetUp: () => true, bundle })).toEqual([]);

    const engine = createVoiceProcess({ modelDir: dir, log: (line) => console.log(line) }), phonon = phononOn(shelf, (line) => console.log(line)), speaking = createSpeakingServices({}, { kokoro: engine, phonon, shelf, usedWithoutPick: () => modelUsedHere("speak", undefined, bundle())?.id }), thinker = thinkerStandIn();
    thinker.script.push([], [ANSWER], [ANSWER], [ANSWER]);
    const engines: SelectableInstance[] = [{ instanceId: "stand-in", driverKind: "claudeAgent", snapshot: { state: "available", authenticated: true }, models: { default: "stand-in", options: [{ id: "stand-in", label: "Stand-in" }] } }];
    const service = createMixedCalls({
      dictation: createDictationServices({ ownServer: () => ({ url: "", model: "" }), hearing: { engine, peel: engine, shelf } }), speaking,
      key: () => "", keyIsAway: () => false, isSetUp: () => true, language: () => "auto", computer: () => "Workshop PC", bundle,
      engines: async () => engines, modelWithoutPick: async () => ({ instanceId: "stand-in", model: "stand-in" }), thinkers: { on: () => thinker }, usageOf: () => () => () => {},
    });
    const frames: CallFrame[] = [], sound: Uint8Array[] = [];
    const controller = new CallController({
      store: { onChange: () => () => false }, send: async () => ({ kind: "started", messageId: "m1" }), respond: async () => ({ ok: true }), queued: () => false, hasMovedAway: () => false, waitsForAnotherBot: () => false, signedIn: () => true, personKey: () => undefined,
      activity: () => "idle", broadcast: () => {}, service: (botId) => service(botId, mix), settings: () => ({ readTypedReplies: true, idleMinutes: 5 }),
      voice: (_bot, { id }) => ({ voice: "", speed: 1, language: "auto", ...callSettingsFor(cfg, id, []), pause: "eager" }), opening: () => ({ instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], likely: ["en"] }), language: () => "en",
      lookUp: async () => "", speakable: (text) => [text], gist: async (_bot, answer) => answer, writeTask: async () => null, ownWorkMeant: () => false, otherBots: () => [], stopBot: async () => false, callEnded: () => {}, words: { put: () => {} }, recordCall: () => {}, log: () => {},
    });
    try {
      expect(await controller.start({ auth: owner, botId: "b1", botName: "Ada", threadId: "t1", client: "desktop" })).toMatchObject({ call: { status: "live" } });
      const call = controller.soundOf(controller.current()!.callId, owner)!({ tell: (frame) => { frames.push(frame); }, sound: (pcm) => { sound.push(pcm); }, close: () => {} });
      const recording = Buffer.concat([Buffer.from(await (await fetch(RECORDING)).arrayBuffer()).subarray(WAV_HEADER), Buffer.alloc(HEARD_RATE * 2 * 3)]);
      for (let at = 0; at < recording.length; at += PIECE_BYTES) {
        call.sound(recording.subarray(at, at + PIECE_BYTES));
        await sleep(PIECE_MS);
      }
      await expect.poll(() => thinker.asked.join(" ").toLowerCase(), { timeout: 30_000 }).toContain("what your country can do for you");
      await expect.poll(() => sound.reduce((sum, pcm) => sum + pcm.byteLength, 0) / 2 / SPOKEN_RATE, { timeout: 60_000 }).toBeGreaterThan(2);
      await sleep(2_000);
      expect((await wordsIn(asHeard(Buffer.concat(sound)))).toLowerCase()).toContain("two meetings tomorrow");

      const says = saysSamplesHere({ mix, speaking, here: bundle() })!, never = new AbortController().signal;
      const [voice] = await says.part.voices("", never, says.model);
      const sample = await createVoiceSamples(() => path.join(dir, "samples"))(says, voice!.id, never);
      expect((await wordsIn(asHeard(Buffer.from(sample).subarray(WAV_HEADER)))).toLowerCase()).toContain("how i sound");
    } finally {
      await controller.shutdown();
      await Promise.all([engine.stop(), phonon?.stop()]);
    }
  });

  async function wordsIn(pcm: Buffer): Promise<string> {
    const events: DictationEvent[] = [];
    const line = await createTinyAsrDictation({ shelf }).open({ key: "", language: "en", likelyLanguages: ["en"], vocabulary: [], personWroteWords: false }, (event) => events.push(event), new AbortController().signal);
    line.sound(pcm);
    line.finish();
    await expect.poll(() => events.at(-1)?.type, { timeout: 60_000 }).toBe("done");
    const { text } = events.at(-1) as Extract<DictationEvent, { type: "done" }>;
    console.log(`heard back: "${text}"`);
    return text;
  }
});
