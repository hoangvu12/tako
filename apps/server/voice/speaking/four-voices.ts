import { existsSync, readFileSync } from "node:fs";

import type { CopyingModelId, VoiceGpuFailed } from "../../../../packages/shared/own-voices.ts";
import { NEUTTS, POKKA, POKKA_MINI, REVERB, type LocalModel, type LocalShelf } from "../../local-voice/shelf.ts";
import { fourVoices } from "../four-voices.ts";
import { neuttsOn } from "./neutts.ts";
import type { OwnVoiceFiles } from "../own/voices.ts";
import type { OwnVoicesFor, PipedVoice } from "./piped-voice.ts";
import { pokkaMiniOn, pokkaOn } from "./pokka.ts";
import { reverbOn } from "./reverb.ts";
import { createRunsOn, type RunsOnChoice } from "./runs-on.ts";

type Shelf = Pick<LocalShelf, "file" | "write" | "runsHere" | "bytesLeft">;

export interface FourVoicesParts {
  shelf: Shelf;
  own: Pick<OwnVoiceFiles, "get" | "forModel">;
  log(line: string): void;
  changed(): void;
  tell(message: VoiceGpuFailed): void;
}

function runsOnOf({ shelf, changed, tell }: FourVoicesParts, model: CopyingModelId, { name }: LocalModel): RunsOnChoice {
  const place = `runs-on/${model}.json`;
  return createRunsOn({
    saved: {
      read() {
        const file = shelf.file(place);
        return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
      },
      write: (saved) => shelf.write(place, JSON.stringify(saved)),
    },
    changed,
    pickedGpuFailed: (how) => tell({ kind: "voice-gpu-failed", model, name, how }),
  });
}

const ownVoicesFor = ({ own }: FourVoicesParts, model: CopyingModelId): OwnVoicesFor => ({
  language: (voice) => own.get(voice)?.language,
  find: (voice, copy, signal) => own.forModel(voice, model, copy, signal),
});

export function fourVoicesOn(parts: FourVoicesParts): readonly PipedVoice[] {
  if (!fourVoices()) return [];
  const { shelf, log } = parts;
  const needs = (id: CopyingModelId, model: LocalModel) => ({ shelf, log, own: ownVoicesFor(parts, id), runsOn: runsOnOf(parts, id, model) });
  return [
    ...(shelf.runsHere(NEUTTS.id) ? [neuttsOn({ shelf, log, own: ownVoicesFor(parts, "neutts") })] : []),
    ...(shelf.runsHere(POKKA_MINI.id) ? [pokkaMiniOn(needs("pokka-mini", POKKA_MINI))] : []),
    ...(shelf.runsHere(POKKA.id) ? [pokkaOn(needs("pokka", POKKA))] : []),
    ...(shelf.runsHere(REVERB.id) ? [reverbOn(needs("reverb", REVERB))] : []),
  ];
}
