import type { GpuFailure, RunsOn, RunsOnPick } from "../../../../packages/shared/own-voices.ts";

const UNNAMED = "";

export interface RunsOnChoice {
  wantsGpu(): boolean;
  sawCard(card: string | null): void;
  gpuFailed(how: GpuFailure): void;
  pick(picked: RunsOnPick): void;
  state(): RunsOn | undefined;
}

export const CPU_ONLY: RunsOnChoice = { wantsGpu: () => false, sawCard() {}, gpuFailed() {}, pick() {}, state: () => ({ choice: "none", why: "model-has-no-gpu-version" }) };

export interface SavedRunsOn { picked?: RunsOnPick; card?: string }

export interface RunsOnParts {
  saved: { read(): SavedRunsOn; write(saved: SavedRunsOn): void };
  changed(): void;
  pickedGpuFailed(how: GpuFailure): void;
}

export function createRunsOn({ saved, changed, pickedGpuFailed }: RunsOnParts): RunsOnChoice {
  let card: string | null | undefined = saved.read().card, failed: GpuFailure | undefined;
  const picked = () => saved.read().picked ?? "automatic";
  const save = (change: SavedRunsOn) => saved.write({ ...saved.read(), ...change });
  const wantsGpu = () => card !== null && !failed && picked() !== "cpu";
  return {
    wantsGpu,
    sawCard(found) {
      if (card === found) return;
      card = found;
      save({ card: found ?? undefined });
      changed();
    },
    gpuFailed(how) {
      if (failed) return;
      failed = how;
      card ??= UNNAMED;
      changed();
      if (picked() === "gpu") pickedGpuFailed(how);
    },
    pick(next) {
      failed = undefined;
      save({ picked: next });
      changed();
    },
    state() {
      if (card === null) return { choice: "none", why: "no-usable-gpu" };
      if (card === undefined) return undefined;
      return { choice: "open", picked: picked(), now: wantsGpu() ? "gpu" : "cpu", gpu: card, ...(failed && picked() !== "cpu" ? { gpuFailed: failed } : {}) };
    },
  };
}
