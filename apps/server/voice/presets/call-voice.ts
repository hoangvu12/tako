import type { CallVoiceOnDevice, Mix } from "../../../../packages/shared/voice-presets.ts";
import { LOCAL_MODELS, type LocalShelf } from "../../local-voice/shelf.ts";
import { modelUsedHere, type VoiceHere } from "./models-here.ts";

export interface CallVoiceDeps {
  mix(): Mix | null;
  shelf: Pick<LocalShelf, "list" | "bytesLeft" | "download" | "cancel">;
  here(threadId: string): VoiceHere;
  device(): string;
  canSaySamples(): boolean;
}

function modelsOnComputer(mix: Mix | null, here: VoiceHere): { downloads: string[]; cannotRun: boolean } {
  const parts = mix ? [["hear", mix.hears], ["speak", mix.speaks]] as const : [];
  const used = parts.filter(([, { from }]) => from === "local").map(([part, { model }]) => modelUsedHere(part, model, here));
  return { downloads: used.flatMap((model) => (model ? [model.downloadedAs] : [])), cannotRun: used.includes(undefined) };
}

function wholeSizeOf(ids: readonly string[]): number {
  const files = LOCAL_MODELS.filter(({ id }) => ids.includes(id)).flatMap((model) => [...model.files, ...model.needs.flat()]);
  return [...new Map(files.map(({ path, bytes }) => [path, bytes])).values()].reduce((sum, bytes) => sum + bytes, 0);
}

export function createCallVoice({ mix, shelf, here, device, canSaySamples }: CallVoiceDeps) {
  const wanted = (threadId: string) => {
    const { downloads: ids, cannotRun } = modelsOnComputer(mix(), here(threadId));
    return { ids, cannotRun, models: shelf.list().filter(({ id }) => ids.includes(id)) };
  };

  function now(threadId: string): CallVoiceOnDevice {
    const { ids, cannotRun, models } = wanted(threadId);
    const bytes = wholeSizeOf(ids), received = bytes - shelf.bytesLeft(ids);
    const failed = models.flatMap(({ state }) => (state.phase === "failed" ? [state] : []))[0];
    const phase = cannotRun ? "cannot-run"
      : models.every(({ state }) => state.phase === "ready") ? "ready"
      : models.some(({ state }) => state.phase === "downloading") ? "downloading"
      : failed ? "failed"
      : models.some(({ state }) => state.phase === "unfinished") ? "unfinished" : "missing";
    return { device: device(), phase, received, bytes, ...(phase === "failed" && failed?.offline ? { offline: true } : {}), ...(canSaySamples() ? { canSaySamples: true } : {}) };
  }

  return {
    now,
    download(threadId: string): CallVoiceOnDevice {
      const { cannotRun, models } = wanted(threadId);
      if (!cannotRun) for (const { id, state } of models) if (state.phase !== "ready") shelf.download(id).catch(() => undefined);
      return now(threadId);
    },
    async stop(threadId: string): Promise<CallVoiceOnDevice> {
      for (const { id, state } of wanted(threadId).models) if (state.phase === "downloading") await shelf.cancel(id);
      return now(threadId);
    },
  };
}
