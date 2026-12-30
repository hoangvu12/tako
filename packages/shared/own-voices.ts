export const COPYING_MODEL_IDS = ["neutts", "pokka-mini", "pokka", "reverb"] as const;
export type CopyingModelId = (typeof COPYING_MODEL_IDS)[number];

export const RUNS_ON_PICKS = ["automatic", "gpu", "cpu"] as const;
export type RunsOnPick = (typeof RUNS_ON_PICKS)[number];
export type GpuFailure = "did-not-start" | "stopped-while-speaking";

/** `gpu` is the card's name, empty when it failed before it could be named. Absent while it is not known: before the model is downloaded and its program has started once. */
export type RunsOn =
  | { choice: "none"; why: "model-has-no-gpu-version" | "no-usable-gpu" }
  | { choice: "open"; picked: RunsOnPick; now: "gpu" | "cpu"; gpu: string; gpuFailed?: GpuFailure };

/** The person picked the GPU for a voice model and it failed, so the CPU speaks: told once until Tako restarts or the pick changes. */
export interface VoiceGpuFailed {
  kind: "voice-gpu-failed";
  model: CopyingModelId;
  name: string;
  how: GpuFailure;
}
