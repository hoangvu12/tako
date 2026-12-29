// Licenses: Peel Listen 1 Apache-2.0 (Banana Peel Labs), trained from SpeedASR-v1-65M Apache-2.0 (SpeedAudio). sherpa-onnx
// Apache-2.0 (k2-fsa), with ONNX Runtime MIT (Microsoft) beside it.
import type { ModelFile } from "./models.ts";

const MODEL = "https://huggingface.co/BananaPeelLabs/peel-listen-1/resolve/e0b0d515b74bdc63f7ca8dd63a95493038d35392";
const model = (name: string, from: string, bytes: number, sha256: string): ModelFile => ({ path: `peel/${name}`, url: `${MODEL}/${from}`, bytes, sha256 });

export const PEEL_FILES: readonly ModelFile[] = [
  model("encoder.int8.onnx", "71mb/encoder.int8.onnx", 69150050, "1d4aebf88769c32a29b0c57a27b66cb6e857b2816a42543f44715a92bb903299"),
  model("decoder.int8.onnx", "71mb/decoder.int8.onnx", 1317934, "f563130651337cc46c051b1610feca10c546efe0831d4a9e4add25b896543baa"),
  model("joiner.int8.onnx", "71mb/joiner.int8.onnx", 261395, "7aa80a0f34fc9892ced0786ca352e479462386dba265788535a198fa718b2cb7"),
  model("tokens.txt", "71mb/tokens.txt", 5180, "a238b7a0fa67aa6be998ca13dd129d69c50639970583e32232dd149e5448210a"),
  model("bpe.vocab", "bpe.vocab", 12576, "61b1d1041920f2c48a351a62775aa03170a90dc1ba1ccbc5da600a8ea94863b1"),
  model("low-memory.cfg", "low-memory.cfg", 39, "bb0501c263af84372a9f859cea1e24ce53ed53961c05002de341c54c8b2520bd"),
];

export const PEEL_ADDON = "peel-program/sherpa-onnx.node";
const program = (system: string, bytes: number, sha256: string, kept: Readonly<Record<string, number>>): readonly ModelFile[] => [{
  path: "peel-program/sherpa-onnx.tgz", url: `https://registry.npmjs.org/sherpa-onnx-${system}/-/sherpa-onnx-${system}-2.0.4.tgz`, bytes, sha256,
  keepFromArchive: Object.entries(kept).map(([name, size]) => ({ from: `package/${name}`, path: `peel-program/${name}`, bytes: size })),
}];
const PROGRAMS: Readonly<Record<string, readonly ModelFile[]>> = {
  "win32-x64": program("win-x64", 9321134, "c06fd841b2b3c62b2c4f31b47a5262c4924d30872c2f4b6ba415f8cc40e44cee", { "sherpa-onnx.node": 760320, "sherpa-onnx-c-api.dll": 5864960, "onnxruntime.dll": 17799168 }),
  "linux-x64": program("linux-x64", 11957555, "12ea991d3532b9f0780071e52d706ff744b3badacd54600652ea667e9a98c7ab", { "sherpa-onnx.node": 1024344, "libsherpa-onnx-c-api.so": 8143624, "libonnxruntime.so": 27026609 }),
  "linux-arm64": program("linux-arm64", 14753238, "ac29f524c3746ad7f3ec97c5a6ee90fdae5b4bcf74c08aae558f8f89f3d26a19", { "sherpa-onnx.node": 947336, "libsherpa-onnx-c-api.so": 7431768, "libonnxruntime.so": 34606912 }),
  "darwin-arm64": program("darwin-arm64", 10822267, "a282cf279c5e437dc66646508952131da7f98c791bdd7c73f7031dcc406c1be0", { "sherpa-onnx.node": 947008, "libsherpa-onnx-c-api.dylib": 7013208, "libonnxruntime.dylib": 29006384 }),
};
export const PEEL_PROGRAM_FILES: readonly ModelFile[] = PROGRAMS[`${process.platform}-${process.arch}`] ?? [];
