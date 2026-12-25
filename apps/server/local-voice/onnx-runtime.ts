import { createRequire } from "node:module";
import { isMainThread } from "node:worker_threads";
import { Tensor } from "onnxruntime-common";

interface NativeSession {
  readonly inputMetadata: ReadonlyArray<{ name: string }>;
  readonly outputMetadata: ReadonlyArray<{ name: string }>;
  loadModel(file: string, options: SessionOptions): Promise<void>;
  run(feeds: Record<string, Tensor>, fetches: Record<string, null>, options: object): Record<string, Tensor>;
  dispose(): void;
}

interface Addon {
  InferenceSession: new () => NativeSession;
  initOrtOnce(logLevel: number, tensor: typeof Tensor, mainThread: boolean): void;
}

interface SessionOptions {
  intraOpNumThreads: number;
  graphOptimizationLevel?: "extended";
}

export interface Session {
  readonly inputNames: readonly string[];
  run(feeds: Record<string, Tensor>): Promise<Record<string, Tensor>>;
  release(): void;
}

export interface OnnxRuntime {
  Tensor: typeof Tensor;
  open(model: string, options: SessionOptions): Promise<Session>;
}

const LOG_WARNINGS = 2;

/** onnxruntime-node's native addon, driven without its JavaScript half: that package finds the addon only inside itself. */
export function loadOnnxRuntime(addonFile: string): OnnxRuntime {
  const addon = createRequire(import.meta.url)(addonFile) as Addon;
  addon.initOrtOnce(LOG_WARNINGS, Tensor, isMainThread);
  return {
    Tensor,
    open: async (model, options) => {
      const native = new addon.InferenceSession();
      await native.loadModel(model, options);
      const everyOutput = Object.fromEntries(native.outputMetadata.map(({ name }) => [name, null]));
      return {
        inputNames: native.inputMetadata.map(({ name }) => name),
        run: async (feeds) => native.run(feeds, everyOutput, {}),
        release: () => native.dispose(),
      };
    },
  };
}
