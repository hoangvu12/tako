import { encodeWav } from "../../local-voice/wav.ts";
import type { ModelShelf } from "../contract.ts";
import type { DictationLine, DictationService, DictationServiceId, OpenDictation } from "./contract.ts";
import { failureIn, joined } from "./live-line.ts";
import { createPauseCutter } from "./pauses.ts";

const RATE = 16_000;
const AT_ONCE = 3;
const PIECE_MS = 60_000;

export type Transcribe = (wav16kMono: Uint8Array, input: OpenDictation, signal: AbortSignal) => Promise<string>;
export type TryOut = NonNullable<DictationService["tryOut"]>;

const wavOf = (pcm: Buffer): Uint8Array =>
  encodeWav(Float32Array.from({ length: pcm.length / 2 }, (_, index) => pcm.readInt16LE(index * 2) / 32_768), RATE);

export const createPieceDictation = (id: DictationServiceId, transcribe: Transcribe, { tryOut, takesVocabulary = false, models }: { tryOut: TryOut; takesVocabulary?: boolean; models?: ModelShelf }): DictationService => ({
  id,
  words: "pauses",
  ...(models ? { models } : {}),
  takesVocabulary: () => takesVocabulary,
  tryOut,
  open: async (input, on): Promise<DictationLine> => {
    const texts: Array<string | null> = [], queue: Array<() => Promise<void>> = [];
    const stop = new AbortController();
    let running = 0, finishing = false, told = "";

    const settle = () => {
      const pending = texts.indexOf(null);
      const settled = joined(texts.slice(0, pending < 0 ? undefined : pending) as string[]);
      if (pending < 0 && finishing) {
        stop.abort();
        return on({ type: "done", text: settled });
      }
      if (settled !== told) on({ type: "words", settled: told = settled, loose: "" });
    };
    const next = () => {
      while (running < AT_ONCE && queue.length) {
        running += 1;
        void queue.shift()!().then(() => {
          running -= 1;
          if (stop.signal.aborted) return;
          settle();
          next();
        }, (error) => {
          if (stop.signal.aborted) return;
          stop.abort();
          on(failureIn(error));
        });
      }
    };
    const cutter = createPauseCutter((pcm) => {
      const place = texts.push(null) - 1;
      queue.push(async () => {
        const text = await transcribe(wavOf(pcm), input, AbortSignal.any([stop.signal, AbortSignal.timeout(PIECE_MS)]));
        texts[place] = text;
      });
      next();
    });

    return {
      sound: (pcm) => { if (!finishing) cutter.sound(pcm); },
      finish: () => {
        if (finishing || stop.signal.aborted) return;
        cutter.end();
        finishing = true;
        if (!texts.includes(null)) settle();
      },
      cancel: () => stop.abort(),
    };
  },
});
