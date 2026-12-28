import type { Hears, KeyedService, PresetNeed, Speaks } from "../../../../packages/shared/voice-presets.ts";
import type { ModelGroup } from "../../local-voice/models.ts";
import { idOnComputer, modelUsedHere, type VoiceHere } from "./models-here.ts";

const PROGRAM_THE_MODELS_RUN_ON = "program";

export interface PartsHere {
  isSetUp(id: KeyedService): boolean;
  bundle(): VoiceHere;
}

export const keysMissing = (ids: readonly KeyedService[], { isSetUp }: Pick<PartsHere, "isSetUp">): PresetNeed[] =>
  [...new Set(ids)].filter((id) => !isSetUp(id)).map((service) => ({ kind: "key", service }));

const download = (model: string, bytes: number, downloads: readonly string[], isRunning: boolean): PresetNeed => ({ kind: "download", model, bytes, downloads, ...(isRunning ? { isRunning } : {}) });

export function needsToHearAndSpeak({ hears, speaks }: { hears: Hears; speaks?: Speaks }, here: PartsHere): PresetNeed[] {
  const voice = here.bundle();
  const picks: ReadonlyArray<readonly [ModelGroup, Hears | Speaks]> = [["hear", hears], ...(speaks ? [["speak", speaks] as const] : [])];
  const onComputer = picks.filter(([, { from }]) => from === "local").map(([part, { model }]) => ({ id: idOnComputer(part, model, voice), model: modelUsedHere(part, model, voice) }));
  const cannotRun = onComputer.filter(({ model }) => !model).map(({ id }): PresetNeed => ({ kind: "cannot-run", model: id }));
  const notReady = onComputer.flatMap(({ model }) => (model && model.state.phase !== "ready" ? [model] : [])), itsFiles = notReady.map(({ downloadedAs }) => downloadedAs);
  const programBytesLeft = voice.programBytesLeft(itsFiles);
  return [
    ...keysMissing([hears.from, ...(speaks ? [speaks.from] : [])].filter((id) => id !== "local"), here),
    ...cannotRun,
    ...notReady.filter(({ bytesLeft }) => bytesLeft > 0).map(({ id, bytesLeft, downloadedAs, state }) => download(id, bytesLeft, [downloadedAs], state.phase === "downloading")),
    ...(programBytesLeft ? [download(PROGRAM_THE_MODELS_RUN_ON, programBytesLeft, itsFiles, notReady.some(({ state }) => state.phase === "downloading"))] : []),
  ];
}
