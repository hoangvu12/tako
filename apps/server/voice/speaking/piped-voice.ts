import type { VoiceListId } from "../../../../packages/shared/wire.ts";
import type { Voice } from "../../../../packages/shared/voice-services.ts";
import type { LocalModel, LocalShelf } from "../../local-voice/shelf.ts";
import { CallRefused } from "../contract.ts";
import type { Copy, VoiceForModel } from "../own/voices.ts";
import { baseLanguage } from "../languages.ts";
import type { Spoken } from "./contract.ts";
import { keepProgram, type KeptProgram, type StartedProgram } from "./kept-program.ts";
import type { VoiceOnComputer } from "./on-computer.ts";
import { ProgramEnded, ProgramStopped, type Piped } from "./piped-program.ts";
import type { RunsOnChoice } from "./runs-on.ts";
import { languageToSpeak } from "./spoken-language.ts";
import { partsOf } from "./text-parts.ts";
import { untilStopped } from "./until-stopped.ts";

const MOST_CHARACTERS = 300, MOST_SYLLABLE_SIGNS = 100;
const WRITTEN_IN_SYLLABLES = ["zh", "yue", "ko"];

export interface PipedVoiceParts {
  model: LocalModel;
  voiceList: VoiceListId;
  voices(): Promise<readonly Voice[]>;
  start(on: "gpu" | "cpu"): StartedProgram<Piped>;
  toSay(part: string, sentence: Spoken, own: VoiceForModel | undefined): Promise<readonly string[]>;
  own: OwnVoicesFor;
  runsOn: RunsOnChoice;
  shelf: Pick<LocalShelf, "bytesLeft">;
  soundWithinMs?: number;
  idleMs?: number;
  log(line: string): void;
}

export interface OwnVoicesFor {
  language(voice: string): Promise<string | undefined>;
  find(voice: string, copy: Copy, signal: AbortSignal): Promise<VoiceForModel | undefined>;
}

export type PipedVoice = VoiceOnComputer & Pick<KeptProgram<unknown>, "stop"> & Pick<PipedVoiceParts, "runsOn"> & { copy(fields: readonly string[], signal: AbortSignal): Promise<void>; sayWith(own: VoiceForModel, said: Pick<Spoken, "language" | "text">, signal: AbortSignal): AsyncGenerator<Uint8Array> };

async function* without(bytes: number, sound: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  let left = bytes;
  for await (const piece of sound) {
    if (piece.length > left) yield left ? piece.subarray(left) : piece;
    left = Math.max(0, left - piece.length);
  }
}

async function ended(answer: AsyncIterable<unknown>): Promise<void> {
  const answers = answer[Symbol.asyncIterator]();
  while (!(await answers.next()).done);
}

export function createPipedVoice({ model, voiceList, voices, start, toSay, own, runsOn, shelf, soundWithinMs, idleMs, log }: PipedVoiceParts): PipedVoice {
  const wanted = () => runsOn.wantsGpu() ? "gpu" : "cpu";
  let startedOn: "gpu" | "cpu" = "cpu";
  const program = keepProgram<Piped>({
    start() {
      startedOn = wanted();
      return start(startedOn);
    },
    sentencesAtOnce: 1,
    idleMs,
  });

  const learnFrom = ({ readyWith: [backend, card = "", whyNoCard = ""] }: Piped) => {
    if (startedOn === "cpu") return;
    if (backend !== "cpu") return runsOn.sawCard(card);
    startedOn = "cpu";
    if (!whyNoCard) return runsOn.sawCard(null);
    log(`${model.name} speaks on the CPU, because the GPU did not start: ${whyNoCard}`);
    runsOn.gpuFailed("did-not-start");
  };

  const languageOf = async (voice: string) => await own.language(voice) ?? (await voices()).find(({ id }) => id === voice)?.languages?.[0];

  const refuseWithoutFiles = () => { if (shelf.bytesLeft([model.id])) throw new CallRefused("service", "its files are not all here"); };

  const ready = async (use: ReturnType<typeof program.use>, signal: AbortSignal): Promise<Piped> => {
    if (startedOn !== wanted()) await program.stop();
    try {
      const piped = await untilStopped(use.ready(), signal);
      learnFrom(piped);
      return piped;
    } catch (error) {
      if (signal.aborted || startedOn === "cpu" || !(error instanceof ProgramEnded)) throw error;
      runsOn.gpuFailed("did-not-start");
      return ready(use, signal);
    }
  };

  type FindsOwn = (piped: Piped) => Promise<VoiceForModel | undefined>;

  async function* sayPart(use: ReturnType<typeof program.use>, part: string, sentence: Spoken, findOwn: FindsOwn, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const piped = await ready(use, signal), given = await toSay(part, sentence, await findOwn(piped));
    let said = 0;
    try {
      for await (const piece of piped.ask("speak", given, signal)) {
        said += piece.length;
        yield piece;
      }
    } catch (error) {
      if (signal.aborted || error instanceof ProgramStopped || !runsOn.wantsGpu()) throw error;
      log(`${model.name} goes on with the CPU, because the GPU stopped: ${String(error)}`);
      runsOn.gpuFailed("stopped-while-speaking");
      yield* without(said, (await ready(use, signal)).ask("speak", given, signal));
    }
  }

  async function* say(sentence: Spoken, findOwn: FindsOwn, signal: AbortSignal): AsyncGenerator<Uint8Array> {
    const use = program.use();
    try {
      refuseWithoutFiles();
      const language = languageToSpeak(sentence, model.languages, await languageOf(sentence.voice)), most = WRITTEN_IN_SYLLABLES.includes(baseLanguage(language)) ? MOST_SYLLABLE_SIGNS : MOST_CHARACTERS;
      for (const part of partsOf(sentence.text, most)) yield* sayPart(use, part, { ...sentence, language }, findOwn, signal);
    } finally {
      use.done();
    }
  }

  return {
    model,
    voiceList,
    voices,
    runsOn,
    soundWithinMs,
    waitForPlace: program.waitForPlace,
    async warm() {
      const never = new AbortController().signal, leave = await program.waitForPlace(never), use = program.use();
      try {
        refuseWithoutFiles();
        await ready(use, never);
      }
      finally {
        use.done();
        leave();
      }
    },
    async copy(fields, signal) {
      const leave = await program.waitForPlace(signal), use = program.use();
      try {
        refuseWithoutFiles();
        for (;;) {
          const piped = await ready(use, signal);
          try {
            return await ended(piped.ask("copy", fields, signal));
          } catch (error) {
            if (signal.aborted || !(error instanceof ProgramEnded) || !runsOn.wantsGpu()) throw error;
            runsOn.gpuFailed("stopped-while-speaking");
          }
        }
      } finally {
        use.done();
        leave();
      }
    },
    languageOf,
    speak: (sentence, signal) => say(sentence, (piped) => own.find(sentence.voice, (fields) => ended(piped.ask("copy", fields, signal)), signal), signal),
    async *sayWith(mine, said, signal) {
      const leave = await program.waitForPlace(signal);
      try {
        yield* say({ key: "", voice: "", speed: 1, before: "", ...said }, async () => mine, signal);
      } finally {
        leave();
      }
    },
    stop: program.stop,
  };
}
