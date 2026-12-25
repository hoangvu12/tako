import { createLocalVoiceRoutes, type HearModelInfo, type HearState } from "../routes/local-voice.ts";
import type { RouteHandler } from "../routes/table.ts";
import { isBuiltInVoice, DEFAULT_VOICE } from "./engine.ts";
import { groupOf, MODEL_FILES, ModelStore, PARAKEET_FILES, PARAKEET_LANGUAGES, RUNTIME_FILES, TOTAL_BYTES, type DownloadState, type ModelFile } from "./models.ts";
import { createVoiceProcess, type VoiceProcess } from "./voice-process.ts";

const bytesOf = (files: readonly ModelFile[]) => files.reduce((sum, file) => sum + file.bytes, 0);
export const MOONSHINE_BYTES = bytesOf(MODEL_FILES.filter((file) => groupOf(file) !== "speak"));
export const PARAKEET_BYTES = bytesOf(PARAKEET_FILES);

/** One hearing model's share of a store's state. Its files download first, so the first `total` bytes received are
 * its own. */
export function hearStateOf(status: DownloadState, ready: boolean, total: number): HearState {
  if (ready) return { phase: "ready" };
  if (status.phase === "downloading") return { phase: "downloading", received: Math.min(status.received, total), total };
  if (status.phase === "failed") return { phase: "failed", error: status.error };
  return { phase: "missing" };
}

export function localVoiceRoutes({ models = new ModelStore(), parakeet = new ModelStore({ dir: models.dir, files: PARAKEET_FILES }), engine = createVoiceProcess({ modelDir: models.dir, log: (line) => console.warn(line) }), runtimeAvailable = RUNTIME_FILES.length > 0 }: {
  models?: ModelStore;
  /** The multilingual hearing model, fetched only when someone picks it. */
  parakeet?: ModelStore;
  engine?: VoiceProcess;
  runtimeAvailable?: boolean;
} = {}): RouteHandler {
  const hearModels = (): HearModelInfo[] => [
    { id: "moonshine-base", bytes: MOONSHINE_BYTES, languages: "en", state: hearStateOf(models.status(), models.ready("hear"), MOONSHINE_BYTES) },
    { id: "parakeet-v3", bytes: PARAKEET_BYTES, languages: PARAKEET_LANGUAGES, state: hearStateOf(parakeet.status(), parakeet.ready("hear"), PARAKEET_BYTES) },
  ];
  const voiceStatus = () => models.status({ keepRuntime: parakeet.needsSharedRuntime() });
  return createLocalVoiceRoutes({
    available: async () => runtimeAvailable && engine.neverCrashedOnThisVersion(),
    downloadBytes: TOTAL_BYTES,
    status: voiceStatus,
    prepare: async () => {
      await models.ensure();
      await engine.warm({ hear: true, speak: true });
    },
    cancelAndDeleteDownloaded: async () => {
      if (voiceStatus().phase === "ready") return;
      await engine.stop();
      await models.cancelAndDeleteDownloaded({ keepRuntime: parakeet.needsSharedRuntime() });
    },
    remove: async () => {
      await engine.stop();
      models.remove({ keepRuntime: parakeet.needsSharedRuntime() });
    },
    speak: (text, voice, speed) => engine.speak(text, isBuiltInVoice(voice) ? voice : DEFAULT_VOICE, speed),
    transcribe: (samples, model) => engine.transcribe(samples, model),
    hearModels,
    prepareHear: async (model) => {
      await (model === "parakeet-v3" ? parakeet : models).ensure();
      await engine.warmHear(model);
    },
    removeHear: async (model) => {
      if (model !== "parakeet-v3") return;
      await engine.unload(model);
      parakeet.remove({ keepRuntime: true });
    },
  });
}
