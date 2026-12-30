import { createRequire } from "node:module";

export interface SoundsToCompare { addon: string; folder: string; sounds: readonly Float32Array[]; rate: number }

interface SherpaOnnx {
  createSpeakerEmbeddingExtractor(config: { model: string; numThreads: number; provider: string }): object;
  speakerEmbeddingExtractorCreateStream(extractor: object): object;
  acceptWaveformOnline(stream: object, sound: { samples: Float32Array; sampleRate: number }): void;
  inputFinished(stream: object): void;
  speakerEmbeddingExtractorComputeEmbedding(extractor: object, stream: object, inMemoryOfItsOwn: boolean): Float32Array;
}

process.once("message", ({ addon, folder, sounds, rate }: SoundsToCompare) => {
  const sherpa = createRequire(import.meta.url)(addon) as SherpaOnnx;
  // sherpa-onnx 2.0.4 on Windows can't open some files whose path has letters such as é.
  process.chdir(folder);
  const extractor = sherpa.createSpeakerEmbeddingExtractor({ model: "model.onnx", numThreads: 2, provider: "cpu" });
  const prints = sounds.map((samples) => {
    const stream = sherpa.speakerEmbeddingExtractorCreateStream(extractor);
    sherpa.acceptWaveformOnline(stream, { samples, sampleRate: rate });
    sherpa.inputFinished(stream);
    return sherpa.speakerEmbeddingExtractorComputeEmbedding(extractor, stream, false);
  });
  process.send!(prints, () => process.exit(0));
});
process.on("disconnect", () => process.exit(0));
