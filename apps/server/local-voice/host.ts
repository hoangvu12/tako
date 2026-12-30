import { createLocalVoiceRoutes, type ModelHere } from "../routes/local-voice.ts";
import type { RunsOn } from "../../../packages/shared/own-voices.ts";
import type { RouteHandler } from "../routes/table.ts";
import { isBuiltInVoice, DEFAULT_VOICE } from "./engine.ts";
import { ModelStore, RUNTIME_FILES, type DownloadState, type ModelFile } from "./models.ts";
import { KOKORO, LOCAL_MODELS, LocalShelf, MOONSHINE, PEEL, type LocalModel } from "./shelf.ts";
import type { SpokenLanguages } from "./tinyasr-languages.ts";
import { createVoiceProcess, type VoiceProcess } from "./voice-process.ts";
import { modelsToPick, modelUsedHere, type ModelToPick, type VoiceHere } from "../voice/presets/models-here.ts";
import type { KeptProgram } from "../voice/speaking/kept-program.ts";
import type { VoiceOnComputer } from "../voice/speaking/on-computer.ts";
import type { PipedVoice } from "../voice/speaking/piped-voice.ts";

const sizeOf = (files: readonly ModelFile[]) => files.reduce((sum, { bytes }) => sum + bytes, 0);
const eachOnce = (files: readonly ModelFile[]) => [...new Map(files.map((file) => [file.path, file])).values()];

function voiceFilesHere(models: ModelStore, shelf: LocalShelf, shelved: readonly LocalModel[]) {
  const arrivedOf = (files: readonly ModelFile[]) => files.reduce((sum, file) => sum + models.receivedOf(file), 0);
  const filesOf = new Map(shelved.map(({ id, files, needs }) => [id, { own: files, program: eachOnce(needs.flat()) }]));
  const modelsHere = (): ModelHere[] => shelf.list().map((model) => {
    const { own, program } = filesOf.get(model.id)!;
    const bytes = sizeOf(own), received = arrivedOf(own);
    return {
      ...model, bytes, bytesLeft: bytes - received,
      state: "received" in model.state ? { ...model.state, received } : model.state,
      runsOn: program.map((file) => ({ path: file.path, bytes: file.bytes, bytesLeft: file.bytes - models.receivedOf(file) })),
    };
  });
  const everyProgram = eachOnce(shelved.flatMap(({ needs }) => needs.flat()));
  const stateOfAll = (ids: readonly string[]): DownloadState => {
    const files = eachOnce(ids.flatMap((id) => { const { own, program } = filesOf.get(id)!; return [...own, ...program]; }));
    const states = modelsHere().filter(({ id }) => ids.includes(id)).map(({ state }) => state);
    const canUse = { hear: models.ready("hear"), speak: models.ready("speak") }, soFar = { received: arrivedOf(files), total: sizeOf(files), ...canUse };
    if (states.some(({ phase }) => phase === "downloading")) return { phase: "downloading", ...soFar };
    const failed = states.find((state) => state.phase === "failed");
    if (failed) return { phase: "failed", error: failed.offline ? "no connection" : "the download failed", offline: failed.offline, ...soFar };
    if (states.every(({ phase }) => phase === "ready")) return { phase: "ready", ...canUse };
    return soFar.received === 0 ? { phase: "missing", ...canUse } : { phase: "unfinished", ...soFar };
  };
  const programBytesLeft = (ids: readonly string[]) => {
    const needed = eachOnce(ids.flatMap((id) => filesOf.get(id)!.program));
    return sizeOf(needed) - arrivedOf(needed);
  };
  return { modelsHere, stateOfAll, programBytesLeft, programBytesHere: () => arrivedOf(everyProgram) };
}

export function voiceHere({ models, shelf, shelved = LOCAL_MODELS, spoken, runtimeWorks, peelWorks = true, runsOnOf }: { models: ModelStore; shelf: LocalShelf; shelved?: readonly LocalModel[]; spoken: SpokenLanguages; runtimeWorks: boolean; peelWorks?: boolean; runsOnOf?(id: string): RunsOn | undefined }): VoiceHere {
  const { modelsHere, programBytesLeft } = voiceFilesHere(models, shelf, shelved);
  const runsOnTheRuntime = new Set(shelved.filter(({ needs }) => needs.includes(RUNTIME_FILES)).map(({ id }) => id));
  const working = modelsHere().filter(({ id }) => (runtimeWorks || !runsOnTheRuntime.has(id)) && (peelWorks || id !== PEEL.id));
  return { hear: modelsToPick("hear", working, spoken), speak: modelsToPick("speak", working, spoken, runsOnOf), programBytesLeft };
}

const usedOfEach = (here: VoiceHere): ModelToPick[] => (["hear", "speak"] as const).flatMap((part) => modelUsedHere(part, undefined, here) ?? []);

export const bytesToDownloadFor = (here: VoiceHere): number => {
  const both = usedOfEach(here), { programBytesLeft } = here;
  return both.reduce((sum, { bytesLeft }) => sum + bytesLeft, programBytesLeft(both.map(({ downloadedAs }) => downloadedAs)));
};

export function localVoiceRoutes({ models = new ModelStore(), shelved = LOCAL_MODELS, shelf = new LocalShelf({ dir: models.dir, models: shelved }), engine = createVoiceProcess({ modelDir: models.dir, log: (line) => console.warn(line) }), programs = [], toPick, stopUsing }: {
  models?: ModelStore;
  shelved?: readonly LocalModel[];
  shelf?: LocalShelf;
  engine?: VoiceProcess;
  programs?: ReadonlyArray<Pick<VoiceOnComputer, "model"> & Pick<KeptProgram<unknown>, "stop"> & Partial<Pick<PipedVoice, "runsOn">>>;
  toPick(): VoiceHere;
  stopUsing(): Promise<void>;
}): RouteHandler {
  const { modelsHere, stateOfAll, programBytesHere } = voiceFilesHere(models, shelf, shelved);
  const theWholeVoice = () => usedOfEach(toPick()).map(({ downloadedAs }) => downloadedAs);
  const wholeVoice = () => stateOfAll(theWholeVoice());
  const removeStopped = async (id: string) => {
    const remove = () => shelf.remove(id);
    const program = programs.find(({ model }) => model.id === id);
    await (program ? program.stop(remove) : remove());
  };
  return createLocalVoiceRoutes({
    available: async () => { const { hear, speak } = toPick(); return hear.length > 0 && speak.length > 0; },
    downloadBytes: () => bytesToDownloadFor(toPick()),
    status: wholeVoice,
    prepare: async () => {
      const whole = theWholeVoice(), hear = whole.includes(MOONSHINE.id), speak = whole.includes(KOKORO.id);
      await Promise.all(whole.map((id) => shelf.download(id)));
      if (hear || speak) await engine.warm({ hear, speak });
    },
    cancelAndDeleteDownloaded: async () => {
      if (wholeVoice().phase === "ready") return;
      await stopUsing();
      await engine.stop();
      for (const id of theWholeVoice()) await shelf.cancel(id);
    },
    remove: async () => {
      await engine.stop();
      for (const { id, state } of shelf.list()) if (state.phase !== "downloading") await removeStopped(id);
    },
    models: modelsHere,
    programBytesHere,
    downloadModel: (id) => shelf.download(id),
    runsOnOf: (id) => programs.find(({ model }) => model.id === id)?.runsOn,
    cancelModel: (id) => shelf.cancel(id),
    removeModel: async (id) => {
      await engine.stop();
      await removeStopped(id);
    },
    speak: (text, voice, speed) => engine.speak(text, isBuiltInVoice(voice) ? voice : DEFAULT_VOICE, speed),
    transcribe: (samples) => engine.transcribe(samples),
  });
}
