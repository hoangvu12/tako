import { createLocalVoiceRoutes } from "../routes/local-voice.ts";
import type { RouteHandler } from "../routes/table.ts";
import { isBuiltInVoice, DEFAULT_VOICE } from "./engine.ts";
import { ModelStore, RUNTIME_FILES, TOTAL_BYTES } from "./models.ts";
import { createVoiceProcess, type VoiceProcess } from "./voice-process.ts";

export function localVoiceRoutes({ models = new ModelStore(), engine = createVoiceProcess({ modelDir: models.dir, log: (line) => console.warn(line) }), runtimeAvailable = RUNTIME_FILES.length > 0, stopUsing }: {
  models?: ModelStore;
  engine?: VoiceProcess;
  runtimeAvailable?: boolean;
  stopUsing(): Promise<void>;
}): RouteHandler {
  return createLocalVoiceRoutes({
    available: async () => runtimeAvailable && engine.neverCrashedOnThisVersion(),
    downloadBytes: TOTAL_BYTES,
    status: () => models.status(),
    prepare: async () => {
      await models.ensure();
      await engine.warm({ hear: true, speak: true });
    },
    cancelAndDeleteDownloaded: async () => {
      if (models.status().phase === "ready") return;
      await stopUsing();
      await engine.stop();
      await models.stopDownload();
      models.remove();
    },
    remove: async () => {
      await stopUsing();
      await engine.stop();
      models.remove();
    },
    speak: (text, voice, speed) => engine.speak(text, isBuiltInVoice(voice) ? voice : DEFAULT_VOICE, speed),
    transcribe: (samples) => engine.transcribe(samples),
  });
}
