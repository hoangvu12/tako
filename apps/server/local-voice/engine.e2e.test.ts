// Runs the real models where they are already downloaded: TAKO_VOICE_MODELS_DIR=... pnpm exec vp test run apps/server/local-voice/engine.e2e.test.ts
import { describe, expect, it } from "vite-plus/test";
import { decodeTokens, KOKORO_RATE, LocalVoiceEngine, MOONSHINE_RATE, trimSilence, withinTheModel } from "./engine.ts";
import { ModelStore } from "./models.ts";
import { resample } from "./wav.ts";

const store = process.env.TAKO_VOICE_MODELS_DIR ? new ModelStore() : null;
const ready = store?.status().phase === "ready";

describe("decodeTokens and trimSilence", () => {
  it("joins word pieces and byte tokens", () => {
    const tokenizer = { idToToken: ["<unk>", "<s>", "</s>", "▁Hello", ",", "▁w", "orld", "<0xE2>", "<0x9C>", "<0x93>"] };
    expect(decodeTokens(tokenizer, [1, 3, 4, 5, 6, 7, 8, 9, 2])).toBe("Hello, world✓");
  });

  it("keeps a short pad of silence around the voice", () => {
    const samples = new Float32Array(1000);
    samples.fill(0.5, 400, 600);
    expect(trimSilence(samples, 1000, 50)).toHaveLength(300);
  });
});

describe("withinTheModel", () => {
  it("cuts between words, leaves nothing out and stays within what the model can say", () => {
    const sounds = Array.from({ length: 200 }, (_, at) => "wˈʌn".repeat(1 + at % 3)).join(" "), parts = withinTheModel(sounds);
    expect(parts.join("")).toBe(sounds);
    expect(Math.max(...parts.map(({ length }) => length))).toBeLessThanOrEqual(509);
    expect(parts.slice(0, -1).every((part) => part.endsWith(" "))).toBe(true);
    expect(withinTheModel("n".repeat(1_200)).map(({ length }) => length)).toEqual([509, 509, 182]);
    expect(withinTheModel("")).toEqual([]);
  });
});

describe.skipIf(!ready)("the built-in voice, end to end", () => {
  it("says a sentence full of figures to its end", async () => {
    const engine = new LocalVoiceEngine(store!);
    const halves = ["Sales were $1,284,377 in January, $1,377,461 in February, $1,466,239 in March,", "$1,583,914 in April, $1,694,528 in May, $1,788,346 in June and $1,977,773 in July."];
    const [whole, first, second] = [await engine.speak(halves.join(" "), "af_heart", 1), await engine.speak(halves[0]!, "af_heart", 1), await engine.speak(halves[1]!, "af_heart", 1)];
    expect(whole.length / (first.length + second.length)).toBeGreaterThan(0.9);
  }, 120_000);

  it("says a reply that its own ears hear back word for word", async () => {
    const engine = new LocalVoiceEngine(store!);
    const line = "Sure, you have two meetings tomorrow, the first one at ten thirty.";
    const started = performance.now();
    const audio = await engine.speak(line, "af_heart", 1);
    const spokeIn = performance.now() - started;
    expect(audio.length / KOKORO_RATE).toBeGreaterThan(2);
    const heard = await engine.transcribe(resample(audio, KOKORO_RATE, MOONSHINE_RATE));
    expect(heard.toLowerCase().replace(/[^a-z ]/g, "")).toContain("two meetings tomorrow");
    expect(spokeIn).toBeLessThan(5_000);
  }, 60_000);
});
