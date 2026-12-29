import { createRequire } from "node:module";
import type { ModelStore } from "./models.ts";
import { PEEL_ADDON } from "./peel-files.ts";

const RATE = 16_000;
const SHORTEST_IT_HEARS = RATE;

type Recognizer = object;
type Stream = object;

interface SherpaOnnx {
  createOfflineRecognizer(config: object): Recognizer;
  createOfflineStream(recognizer: Recognizer, hotwords: string): Stream;
  acceptWaveformOffline(stream: Stream, sound: { samples: Float32Array; sampleRate: number }): void;
  decodeOfflineStream(recognizer: Recognizer, stream: Stream): void;
  getOfflineStreamResultAsJson(stream: Stream): string;
}

const inItsLetters = (words: readonly string[]): string =>
  words.map((word) => word.toLowerCase().replaceAll("đ", "d").normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z']+/g, " ").trim()).filter(Boolean).join("/");

function withoutMarks(marked: string): string {
  const words: string[] = [];
  const changeLast = (change: (word: string) => string) => { if (words.length) words.push(change(words.pop()!)); };
  for (const piece of marked.replace(/<[^<> ]+>/g, " $& ").split(/\s+/).filter(Boolean)) {
    if (piece === "<cap>") changeLast((word) => word.replace(/[a-z]/, (letter) => letter.toUpperCase()));
    else if (piece === "<upp>") changeLast((word) => word.toUpperCase());
    else if (/^<[.,?]>$/.test(piece)) changeLast((word) => word + piece[1]);
    else if (piece !== "<unk>") words.push(piece);
  }
  return words.join(" ");
}

export class Peel {
  private readonly models: ModelStore;
  private loaded: { sherpa: SherpaOnnx; recognizer: Recognizer } | null = null;

  constructor(models: ModelStore) {
    this.models = models;
  }

  private load() {
    const sherpa = createRequire(import.meta.url)(this.models.file(PEEL_ADDON)) as SherpaOnnx;
    // sherpa-onnx 2.0.4 on Windows can't open some files whose path has letters such as é.
    process.chdir(this.models.file("peel"));
    const recognizer = sherpa.createOfflineRecognizer({
      modelConfig: {
        transducer: { encoder: "encoder.int8.onnx", decoder: "decoder.int8.onnx", joiner: "joiner.int8.onnx" },
        tokens: "tokens.txt", modelType: "transducer", modelingUnit: "bpe", bpeVocab: "bpe.vocab", numThreads: 3, provider: "cpu:low-memory.cfg",
      },
      decodingMethod: "modified_beam_search", maxActivePaths: 4, hotwordsScore: 1,
    });
    return { sherpa, recognizer };
  }

  async transcribe(samples: Float32Array, words: readonly string[]): Promise<string> {
    const { sherpa, recognizer } = this.loaded ??= this.load();
    const longEnough = new Float32Array(Math.max(samples.length, SHORTEST_IT_HEARS));
    longEnough.set(samples);
    const stream = sherpa.createOfflineStream(recognizer, inItsLetters(words));
    sherpa.acceptWaveformOffline(stream, { samples: longEnough, sampleRate: RATE });
    sherpa.decodeOfflineStream(recognizer, stream);
    return withoutMarks(JSON.parse(sherpa.getOfflineStreamResultAsJson(stream)).text);
  }
}
