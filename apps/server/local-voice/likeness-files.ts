// Licenses: CAM++ zh-en advanced Apache-2.0 (3D-Speaker, Alibaba), exported to ONNX by sherpa-onnx Apache-2.0 (k2-fsa). Its licence text comes with it.
import type { ModelFile } from "./models.ts";

const MODEL = "https://huggingface.co/DimQ1/campplus-zh-en-advanced-onnx/resolve/a0c3eb05137138cd7ba7b1e6ba7380120e2b27a9";
export const LIKENESS_FOLDER = "likeness";

export const LIKENESS_FILES: readonly ModelFile[] = [
  { path: `${LIKENESS_FOLDER}/model.onnx`, url: `${MODEL}/model.onnx`, bytes: 28281165, sha256: "53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b" },
  { path: `${LIKENESS_FOLDER}/LICENSE`, url: `${MODEL}/LICENSE`, bytes: 11357, sha256: "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4" },
];
