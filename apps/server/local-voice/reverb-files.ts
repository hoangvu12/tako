// Licenses: Reverb-TTS weights CC-BY-NC-4.0 (Software Mansion), no commercial use; the Higgs Audio 2 part inside under the Boson Higgs
// Audio 2 Community License and the Meta Llama 3 Community License. llama.cpp MIT; OpenMP Apache-2.0 with LLVM exception.
import { cppRuntimeIn, type ModelFile } from "./models.ts";

const MODEL = "https://huggingface.co/ggml-org/Reverb-TTS-GGUF/resolve/706226c697997cf13153342a684eb642b7700a37";
const model = (name: string, bytes: number, sha256: string): ModelFile => ({ path: `reverb/${name}`, url: `${MODEL}/${name}`, bytes, sha256 });

export const REVERB_FILES: readonly ModelFile[] = [
  model("Reverb-TTS-Q8_0.gguf", 350674176, "c0b7f76360050d9c1fec0f33ffa9f4adad958919c93ea499e65e20a6d9af4e1b"),
  model("mmproj-Reverb-TTS-F16.gguf", 650962720, "eb744678b1ebb052d85c12286146f29a9a118122191031ecf2295dde54beb2c5"),
  { path: "reverb/LICENSES.txt", url: "https://github.com/hoangvu12/tako/releases/download/voice-programs/reverb-b13806-LICENSES.txt", bytes: 42991, sha256: "3ec09ae54e4604e1ffc6b768c7f571fc7e7dd33628a6eeb718cb8b07bfae4682" },
];

const BUILD = "b13806", FOLDER = `llama-${BUILD}`;
export const LLAMA_SERVER = `${FOLDER}/llama-server${process.platform === "win32" ? ".exe" : ""}`;

type Kept = readonly [name: string, bytes: number, inTheArchive?: string];
const program = (name: string, bytes: number, sha256: string, folder: string, kept: readonly Kept[]): ModelFile => ({
  path: `${FOLDER}/${name}`, url: `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/${name}`, bytes, sha256,
  keepFromArchive: kept.map(([file, size, from = file]) => ({ from: folder + from, path: `${FOLDER}/${file}`, bytes: size, ...(file.startsWith("llama-server") ? { isProgram: true } : {}) })),
});

const PROGRAMS: Readonly<Record<string, readonly ModelFile[]>> = {
  "darwin-arm64": [program("llama-b13806-bin-macos-arm64.tar.gz", 17971937, "1f3ff55d96f0bf6ebdeba9d8d95f1af4055633d1a5705ff3d761eb779c1a87e6", "llama-b13806/", [
    ["LICENSE", 1078],
    ["libggml-base.1.dylib", 808536, "libggml-base.1.3.0.dylib"],
    ["libggml-blas.1.dylib", 58776, "libggml-blas.1.3.0.dylib"],
    ["libggml-cpu.1.dylib", 994240, "libggml-cpu.1.3.0.dylib"],
    ["libggml-metal.1.dylib", 6877864, "libggml-metal.1.3.0.dylib"],
    ["libggml-rpc.1.dylib", 268176, "libggml-rpc.1.3.0.dylib"],
    ["libggml.1.dylib", 60016, "libggml.1.3.0.dylib"],
    ["libllama-common.1.dylib", 8623672, "libllama-common.1.2.0.dylib"],
    ["libllama-server-impl.dylib", 10188200],
    ["libllama.1.dylib", 4622976, "libllama.1.2.0.dylib"],
    ["libmtmd.1.dylib", 2682416, "libmtmd.1.2.0.dylib"],
    ["llama-server", 49984],
  ])],
  "linux-x64": [program("llama-b13806-bin-ubuntu-vulkan-x64.tar.gz", 33069829, "72adf0bbfba678b95f39e3945b123d9d714da190cffb2c1f743f5db13986e6a5", "llama-b13806/", [
    ["LICENSE", 1078],
    ["libggml-base.so.1", 969736, "libggml-base.so.1.3.0"],
    ["libggml-cpu-alderlake.so", 1511256],
    ["libggml-cpu-cannonlake.so", 1682400],
    ["libggml-cpu-cascadelake.so", 1698488],
    ["libggml-cpu-cooperlake.so", 1698560],
    ["libggml-cpu-haswell.so", 1519240],
    ["libggml-cpu-icelake.so", 1698488],
    ["libggml-cpu-ivybridge.so", 1454896],
    ["libggml-cpu-piledriver.so", 1450800],
    ["libggml-cpu-sandybridge.so", 1428272],
    ["libggml-cpu-sapphirerapids.so", 1960728],
    ["libggml-cpu-skylakex.so", 1682400],
    ["libggml-cpu-sse42.so", 1040008],
    ["libggml-cpu-x64.so", 1031896],
    ["libggml-cpu-zen4.so", 1698560],
    ["libggml-vulkan.so", 14544856],
    ["libggml.so.1", 51040, "libggml.so.1.3.0"],
    ["libllama-common.so.1", 7620672, "libllama-common.so.1.2.0"],
    ["libllama-server-impl.so", 8877352],
    ["libllama.so.1", 6468024, "libllama.so.1.2.0"],
    ["libmtmd.so.1", 3663736, "libmtmd.so.1.2.0"],
    ["llama-server", 30840],
  ])],
  "win32-x64": [program("llama-b13806-bin-win-vulkan-x64.zip", 31227278, "cad0fecb890914a5e32cf04291d42978d59bf6d82bf71a3013f842336313378e", "", [
    ["LICENSE-LLVM-OpenMP", 19741],
    ["ggml-base.dll", 892416],
    ["ggml-cpu-alderlake.dll", 1546752],
    ["ggml-cpu-cannonlake.dll", 1784320],
    ["ggml-cpu-cascadelake.dll", 1752064],
    ["ggml-cpu-cooperlake.dll", 1761280],
    ["ggml-cpu-haswell.dll", 1555456],
    ["ggml-cpu-icelake.dll", 1762816],
    ["ggml-cpu-ivybridge.dll", 1421824],
    ["ggml-cpu-piledriver.dll", 1416704],
    ["ggml-cpu-sandybridge.dll", 1393152],
    ["ggml-cpu-sapphirerapids.dll", 2041344],
    ["ggml-cpu-skylakex.dll", 1776128],
    ["ggml-cpu-sse42.dll", 1015808],
    ["ggml-cpu-x64.dll", 1003008],
    ["ggml-cpu-zen4.dll", 1772032],
    ["ggml-vulkan.dll", 8555008],
    ["ggml.dll", 78848],
    ["libomp.dll", 856064],
    ["llama-common.dll", 8985600],
    ["llama-server-impl.dll", 10710016],
    ["llama-server.exe", 10240],
    ["llama.dll", 4756992],
    ["mtmd.dll", 3520512],
  ]), cppRuntimeIn(FOLDER)],
};
export const LLAMA_SERVER_FILES: readonly ModelFile[] = PROGRAMS[`${process.platform}-${process.arch}`] ?? [];
