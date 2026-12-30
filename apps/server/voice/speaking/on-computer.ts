import type { SpeedChoice, Voice } from "../../../../packages/shared/voice-services.ts";
import type { VoiceListId } from "../../../../packages/shared/wire.ts";
import type { LocalModel, LocalShelf } from "../../local-voice/shelf.ts";
import { CallRefused } from "../contract.ts";
import { datedShelf } from "../models.ts";
import type { SpeakingService, Spoken } from "./contract.ts";
import { spokenSound } from "./sound.ts";

export interface VoiceOnComputer {
  readonly model: Pick<LocalModel, "id" | "name" | "languages"> & { speeds?: SpeedChoice };
  readonly voiceList: VoiceListId;
  voices(): Promise<readonly Voice[]>;
  languageOf?(voice: string): Promise<string | undefined>;
  soundWithinMs?: number;
  warm(): Promise<void>;
  waitForPlace?(stop: AbortSignal): Promise<() => void>;
  speak(sentence: Spoken, stop: AbortSignal): AsyncGenerator<Uint8Array>;
}

export interface HeldOnComputer { shelf: Pick<LocalShelf, "bytesLeft">; usedWithoutPick(): string | undefined }

export function createOnComputerSpeaking({ shelf, usedWithoutPick }: HeldOnComputer, recommended: VoiceOnComputer, ...others: readonly VoiceOnComputer[]): SpeakingService {
  const all = [recommended, ...others], chosenFrom = (picked: string | undefined) => { const id = picked ?? usedWithoutPick(); return all.find(({ model }) => model.id === id) ?? recommended; };
  return {
    id: "local",
    models: datedShelf(recommended.model, ...others.map(({ model }) => model)),
    languages: (picked) => chosenFrom(picked).model.languages,
    voiceList: (picked) => chosenFrom(picked).voiceList,
    languageOf: async (picked, voice) => chosenFrom(picked).languageOf?.(voice),
    voices: (_key, _signal, picked) => chosenFrom(picked).voices(),
    checkKey: async () => ({ ok: true }),
    warm: (model) => { chosenFrom(model).warm().catch(() => {}); },
    async *speak(sentence, signal) {
      const chosen = chosenFrom(sentence.model);
      let source: AsyncGenerator<Uint8Array> | undefined, leave: (() => void) | undefined;
      try {
        leave = await chosen.waitForPlace?.(signal);
        yield* spokenSound((stop) => source = chosen.speak(sentence, stop), signal, chosen.soundWithinMs);
      } catch (error) {
        if (signal.aborted) return;
        const { id: model, name } = chosen.model, bytes = shelf.bytesLeft([model]);
        if (bytes) throw new CallRefused("service", `${name}: its files are not all here`, { need: { kind: "download", model, bytes, downloads: [model] } });
        throw error instanceof CallRefused ? new CallRefused("service", `${name}: ${error.message}`, error.because) : error;
      } finally {
        void source?.return(undefined);
        leave?.();
      }
    },
  };
}
