// Licenses: Kokoro-82M weights Apache-2.0 (hexgrad); Moonshine base English MIT (Useful Sensors); misaki lexicons
// Apache-2.0 (hexgrad); cmu_misaki_us.json Apache-2.0 (KittenML), derived from CMUdict (BSD-style). Parakeet TDT 0.6B v3
// CC-BY-4.0 (NVIDIA), ONNX export by istupakov (onnx-asr). ONNX Runtime MIT (Microsoft).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface ModelFile {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
  keepFromArchive?: readonly { from: string; path: string; bytes: number }[];
}

const RUNTIME = "https://github.com/microsoft/onnxruntime/releases/download/v1.31.1";
const ADDON = "https://unpkg.com/onnxruntime-node@1.31.1/bin/napi-v6";
export const RUNTIME_ADDON = "runtime/onnxruntime_binding.node";

/** Microsoft's C++ runtime, which onnxruntime.dll needs and Windows does not come with. Beside the addon it is found first. */
const CPP_RUNTIME = "https://download.visualstudio.microsoft.com/download/pr/45d3b8dd-bced-4b37-9974-142f748d710c/4aaf54db0bfc9435f7c3660e1a00237a4b556042bfeea64bde44c2e0194e6ee5/Microsoft.VC.14.44.17.14.CRT.Redist.X64.base.vsix";
const cppLibrary = (name: string, bytes: number) => ({ from: `Contents/VC/Redist/MSVC/14.44.35112/x64/Microsoft.VC143.CRT/${name}`, path: `runtime/${name}`, bytes });

const RUNTIMES: Readonly<Record<string, readonly ModelFile[]>> = {
  "linux-x64": [
    { path: "runtime/onnxruntime-linux-x64-1.31.1.tgz", url: `${RUNTIME}/onnxruntime-linux-x64-1.31.1.tgz`, bytes: 11413655, sha256: "c849e36a1ef3e22d4ff217b9d1ce4a3cf5b9467b975610913ae959ad5b16bdc9", keepFromArchive: [{ from: "onnxruntime-linux-x64-1.31.1/lib/libonnxruntime.so.1.31.1", path: "runtime/libonnxruntime.so.1", bytes: 29345384 }] },
    { path: RUNTIME_ADDON, url: `${ADDON}/linux/x64/onnxruntime_binding.node`, bytes: 519712, sha256: "e3a108803b8bd33c8e9691b52921c37bede7a6886251aa41219f053d268ee231" },
  ],
  "linux-arm64": [
    { path: "runtime/onnxruntime-linux-aarch64-1.31.1.tgz", url: `${RUNTIME}/onnxruntime-linux-aarch64-1.31.1.tgz`, bytes: 10332381, sha256: "5317505e2da99be65f8e2775ba3c2afd6d2961fd78aba1bd8f56159f48820c78", keepFromArchive: [{ from: "onnxruntime-linux-aarch64-1.31.1/lib/libonnxruntime.so.1.31.1", path: "runtime/libonnxruntime.so.1", bytes: 25266408 }] },
    { path: RUNTIME_ADDON, url: `${ADDON}/linux/arm64/onnxruntime_binding.node`, bytes: 551752, sha256: "5d943f6bf8f65c40213bac636f19bcb227ee1d188417c4b6a6f70062579cfb84" },
  ],
  "darwin-arm64": [
    { path: "runtime/onnxruntime-osx-arm64-1.31.1.tgz", url: `${RUNTIME}/onnxruntime-osx-arm64-1.31.1.tgz`, bytes: 36936435, sha256: "2e1344a1926ee50eb25b38153cb6992c3567515aef0e677a1a520a1798896d6f", keepFromArchive: [{ from: "onnxruntime-osx-arm64-1.31.1/lib/libonnxruntime.1.31.1.dylib", path: "runtime/libonnxruntime.1.dylib", bytes: 44797256 }] },
    { path: RUNTIME_ADDON, url: `${ADDON}/darwin/arm64/onnxruntime_binding.node`, bytes: 323512, sha256: "95ab5698fbcb34d035ea98266156ad5a06b76d0ee739ea42d660df6901df390a" },
  ],
  "win32-x64": [
    {
      path: "runtime/cpp-runtime.vsix", url: CPP_RUNTIME, bytes: 3224191, sha256: "4aaf54db0bfc9435f7c3660e1a00237a4b556042bfeea64bde44c2e0194e6ee5",
      keepFromArchive: [cppLibrary("msvcp140.dll", 557728), cppLibrary("msvcp140_1.dll", 35952), cppLibrary("msvcp140_atomic_wait.dll", 50304), cppLibrary("vcruntime140.dll", 124544), cppLibrary("vcruntime140_1.dll", 49792)],
    },
    { path: "runtime/onnxruntime.dll", url: `${ADDON}/win32/x64/onnxruntime.dll`, bytes: 31736672, sha256: "beb6e1edba0e74c132453fe4df113da2ea2b99ef8ea7dfc25696a872efd11c45" },
    { path: RUNTIME_ADDON, url: `${ADDON}/win32/x64/onnxruntime_binding.node`, bytes: 358200, sha256: "8d9f996ff7dcc60c4899aa87aa7abe07d806f9c314882f44a001d0fd8a23d16f" },
  ],
};

export const RUNTIME_FILES: readonly ModelFile[] = RUNTIMES[`${process.platform}-${process.arch}`] ?? [];

const KOKORO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const MOONSHINE = "https://huggingface.co/onnx-community/moonshine-base-ONNX/resolve/b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad";
const MISAKI = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data";
const PARAKEET = "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/96a516af41686ac16739edcdf3f3292d8cab5789";
const KITTEN = "https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf";

const voice = (id: string, sha256: string): ModelFile => ({ path: `kokoro/voices/${id}.bin`, url: `${KOKORO}/voices/${id}.bin`, bytes: 522240, sha256 });

const HEARING_FILES: readonly ModelFile[] = [
  { path: "moonshine/encoder_model_quantized.onnx", url: `${MOONSHINE}/onnx/encoder_model_quantized.onnx`, bytes: 20513063, sha256: "1dd9ab0a7f987113d30affcba5a068d11c8f90fa0223caa3e491ade431ad9751" },
  { path: "moonshine/decoder_model_merged_quantized.onnx", url: `${MOONSHINE}/onnx/decoder_model_merged_quantized.onnx`, bytes: 42498870, sha256: "cc9f3cd6698a369c6008b41aa60aa3fb3322e7f03c9bdf19d8e6b7200afca4f3" },
  { path: "moonshine/tokenizer.json", url: `${MOONSHINE}/tokenizer.json`, bytes: 3761754, sha256: "7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f" },
];

const SPEAKING_FILES: readonly ModelFile[] = [
  { path: "kokoro/model_quantized.onnx", url: `${KOKORO}/onnx/model_quantized.onnx`, bytes: 92361116, sha256: "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478" },
  { path: "kokoro/tokenizer.json", url: `${KOKORO}/tokenizer.json`, bytes: 3497, sha256: "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34" },
  voice("af_heart", "d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b"),
  voice("af_bella", "f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b"),
  voice("af_sarah", "4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a"),
  voice("am_michael", "1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1"),
  voice("am_fenrir", "c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43"),
  voice("am_puck", "fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0"),
  voice("bf_emma", "669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73"),
  voice("bm_george", "c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc"),
  { path: "lexicon/us_gold.json", url: `${MISAKI}/us_gold.json`, bytes: 3000469, sha256: "dc414872a49a28ae6c141463d502fd945f3b2fde040484fdc47d00cc4612686f" },
  { path: "lexicon/us_silver.json", url: `${MISAKI}/us_silver.json`, bytes: 3099517, sha256: "de8f67be911bb6c659187b4a65fd966b6a30e56350e0f790d763210b053ac475" },
  { path: "lexicon/cmu_misaki_us.json", url: `${KITTEN}/g2p/cmu_misaki_us.json`, bytes: 3418388, sha256: "ae564e1a76df3501058a5ec99d135d016759c9475042fb6c3811374daee1ef04" },
];

export const MODEL_FILES: readonly ModelFile[] = [...RUNTIME_FILES, ...HEARING_FILES, ...SPEAKING_FILES];

export const TOTAL_BYTES = MODEL_FILES.reduce((sum, file) => sum + file.bytes, 0);

export const PARAKEET_FILES: readonly ModelFile[] = [
  ...RUNTIME_FILES,
  { path: "parakeet/nemo128.onnx", url: `${PARAKEET}/nemo128.onnx`, bytes: 139764, sha256: "a9fde1486ebfcc08f328d75ad4610c67835fea58c73ba57e3209a6f6cf019e9f" },
  { path: "parakeet/vocab.txt", url: `${PARAKEET}/vocab.txt`, bytes: 93939, sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
  { path: "parakeet/decoder_joint-model.int8.onnx", url: `${PARAKEET}/decoder_joint-model.int8.onnx`, bytes: 18202004, sha256: "eea7483ee3d1a30375daedc8ed83e3960c91b098812127a0d99d1c8977667a70" },
  { path: "parakeet/encoder-model.int8.onnx", url: `${PARAKEET}/encoder-model.int8.onnx`, bytes: 652183999, sha256: "6139d2fa7e1b086097b277c7149725edbab89cc7c7ae64b23c741be4055aff09" },
];

export const HEAR_MODELS = ["moonshine-base", "parakeet-v3"] as const;
export type HearModel = (typeof HEAR_MODELS)[number];
export const DEFAULT_HEAR_MODEL: HearModel = "moonshine-base";

export function isHearModel(value: unknown): value is HearModel {
  return HEAR_MODELS.includes(value as HearModel);
}

/** The languages Parakeet TDT 0.6B v3 was trained to transcribe, ISO 639-1. */
export const PARAKEET_LANGUAGES = ["bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hr", "hu", "it", "lt", "lv", "mt", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "uk"] as const;

export type ModelGroup = "hear" | "speak";

export function groupOf(file: ModelFile): ModelGroup | "runtime" {
  if (file.path.startsWith("runtime/")) return "runtime";
  return file.path.startsWith("moonshine/") || file.path.startsWith("parakeet/") ? "hear" : "speak";
}

/** Shared by every workspace on the computer, outside any data directory a backup copies. */
export function defaultModelDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.TAKO_VOICE_MODELS_DIR) return env.TAKO_VOICE_MODELS_DIR;
  const home = homedir();
  if (platform === "darwin") return path.join(home, "Library", "Caches", "io.github.hoangvu12.tako", "voice");
  if (platform === "win32") return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "tako", "voice");
  return path.join(env.XDG_CACHE_HOME || path.join(home, ".cache"), "tako", "voice");
}

export type DownloadState =
  | { phase: "missing"; hear: boolean; speak: boolean }
  | { phase: "unfinished"; received: number; total: number; hear: boolean; speak: boolean }
  | { phase: "downloading"; received: number; total: number; hear: boolean; speak: boolean }
  | { phase: "ready"; hear: true; speak: true }
  | { phase: "failed"; error: string; offline: boolean; received: number; total: number; hear: boolean; speak: boolean };

export type RuntimeNeed = "nothing" | "installed-files" | "whole-folder";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

function sizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

class Unreachable extends Error {}
export class DownloadCancelled extends Error {}

const installed = (file: ModelFile) => file.keepFromArchive ?? [file];

/** Windows' own tar reads zip archives too; a tar from elsewhere on PATH may not. */
const TAR = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

export class ModelStore {
  private static readonly downloadsSharedByStores = new Map<string, Promise<void>>();
  readonly dir: string;
  private state: DownloadState;
  private running: Promise<void> | null = null;
  private stopping = new AbortController();
  private readonly fetchImpl: Fetch;
  private readonly files: readonly ModelFile[];
  private readonly abortAfterSilentMs: number;

  constructor({ dir = defaultModelDir(), fetchImpl = fetch, files = MODEL_FILES, abortAfterSilentMs = 15_000 }: {
    dir?: string;
    fetchImpl?: Fetch;
    files?: readonly ModelFile[];
    abortAfterSilentMs?: number;
  } = {}) {
    this.abortAfterSilentMs = abortAfterSilentMs;
    this.dir = dir;
    this.fetchImpl = fetchImpl;
    this.files = files;
    this.state = this.rest();
  }

  file(relative: string): string {
    return path.join(this.dir, relative);
  }

  /** Whether every file one half of the voice needs is here. */
  ready(group: ModelGroup): boolean {
    return this.files.filter((file) => groupOf(file) === group || groupOf(file) === "runtime").every((file) => this.present(file));
  }

  private present(file: ModelFile): boolean {
    return installed(file).every(({ path: kept, bytes }) => sizeOf(this.file(kept)) === bytes);
  }

  private rest(keepRuntime: RuntimeNeed = "nothing"): DownloadState {
    const hear = this.ready("hear");
    const speak = this.ready("speak");
    if (hear && speak) return { phase: "ready", hear, speak };
    return this.everythingBut(keepRuntime).length > 0 ? { phase: "unfinished", received: this.received(), total: this.total(), hear, speak } : { phase: "missing", hear, speak };
  }

  status({ keepRuntime }: { keepRuntime?: RuntimeNeed } = {}): DownloadState {
    if (this.state.phase === "downloading") return { ...this.state, received: this.received() };
    if (!this.running && this.state.phase !== "failed") this.state = this.rest(keepRuntime);
    return this.state;
  }

  private total(): number {
    return this.files.reduce((sum, file) => sum + file.bytes, 0);
  }

  private received(): number {
    return this.files.reduce((sum, file) => sum + (this.present(file) ? file.bytes : Math.min(sizeOf(`${this.file(file.path)}.part`), file.bytes)), 0);
  }

  ensure(): Promise<void> {
    if (this.status().phase === "ready") return Promise.resolve();
    this.running ??= this.download().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async download(): Promise<void> {
    const total = this.total();
    const halves = () => ({ hear: this.ready("hear"), speak: this.ready("speak") });
    const { signal } = (this.stopping = new AbortController());
    this.state = { phase: "downloading", received: this.received(), total, ...halves() };
    try {
      for (const file of this.files) {
        signal.throwIfAborted();
        await this.arrive(file, signal);
        if (this.state.phase === "downloading") this.state = { ...this.state, ...halves() };
      }
      signal.throwIfAborted();
      this.state = { phase: "ready", hear: true, speak: true };
    } catch (error) {
      if (signal.aborted) throw new DownloadCancelled("the download was cancelled");
      this.state = { phase: "failed", error: error instanceof Error ? error.message : String(error), offline: error instanceof Unreachable, received: this.received(), total, ...halves() };
      throw error;
    }
  }

  private async arrive(file: ModelFile, signal: AbortSignal): Promise<void> {
    const target = this.file(file.path);
    for (let other; (other = ModelStore.downloadsSharedByStores.get(target)); ) {
      const cancelledByOther = await other.then(() => false, (error: unknown) => {
        if (error instanceof DownloadCancelled) return true;
        throw error;
      });
      if (!cancelledByOther) return;
    }
    const started = this.fetchFile(file, signal)
      .catch((error: unknown) => { throw signal.aborted ? new DownloadCancelled("the download was cancelled") : error; })
      .finally(() => ModelStore.downloadsSharedByStores.delete(target));
    ModelStore.downloadsSharedByStores.set(target, started);
    return started;
  }

  private async fetchFile(file: ModelFile, signal: AbortSignal): Promise<void> {
    const target = this.file(file.path);
    if (this.present(file)) return;
    mkdirSync(path.dirname(target), { recursive: true });
    const part = `${target}.part`;
    for (let attempt = 0; ; attempt += 1) {
      try {
        let have = sizeOf(part);
        if (have > file.bytes) {
          rmSync(part, { force: true });
          have = 0;
        }
        if (have < file.bytes) await this.fetchPart(file, part, have, signal);
        if (sizeOf(part) !== file.bytes || (await sha256Of(part)) !== file.sha256) {
          rmSync(part, { force: true });
          throw new Error(`${path.basename(file.path)} did not match its expected contents`);
        }
        await this.keep(file, part, target);
        return;
      } catch (error) {
        if (attempt >= 3) throw error;
        await sleep(500 * 2 ** attempt, undefined, { signal });
      }
    }
  }

  private async fetchPart(file: ModelFile, part: string, have: number, cancelled: AbortSignal): Promise<void> {
    const quiet = new AbortController();
    const signal = AbortSignal.any([quiet.signal, cancelled]);
    const timer = setTimeout(() => quiet.abort(), this.abortAfterSilentMs);
    try {
      const res = await this.fetchImpl(file.url, { headers: have ? { range: `bytes=${have}-` } : {}, redirect: "follow", signal });
      if (!res.ok || !res.body) throw new Error(`downloading ${path.basename(file.path)} failed (${res.status})`);
      // A server that ignores Range answers 200 with the whole file.
      const append = have > 0 && res.status === 206;
      const body = Readable.fromWeb(res.body as never).on("data", () => timer.refresh());
      await pipeline(body, createWriteStream(part, { flags: append ? "a" : "w" }), { signal });
    } catch (error) {
      // fetch reports every network failure, before or during the body, as a TypeError.
      if (quiet.signal.aborted || error instanceof TypeError) throw new Unreachable(`downloading ${path.basename(file.path)} failed: no connection`, { cause: error });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private async keep(file: ModelFile, part: string, target: string): Promise<void> {
    if (!file.keepFromArchive) return renameSync(part, target);
    for (const { from, path: kept, bytes } of file.keepFromArchive) {
      const { stdout } = await run(TAR, ["-xOf", part, from], { encoding: "buffer", maxBuffer: bytes + 1 });
      const unpacked = `${this.file(kept)}.unpacked`;
      await writeFile(unpacked, stdout);
      renameSync(unpacked, this.file(kept));
    }
    rmSync(part, { force: true });
  }

  async stopDownload(): Promise<void> {
    this.stopping.abort();
    await this.running?.catch(() => undefined);
  }

  remove({ keepRuntime }: { keepRuntime: RuntimeNeed }): void {
    if (this.running) throw new Error("the download is still running");
    for (const file of this.everythingBut(keepRuntime)) rmSync(file, { force: true });
    this.state = this.rest(keepRuntime);
  }

  runtimeNeed(): RuntimeNeed {
    if (this.running) return "whole-folder";
    return this.files.some((file) => groupOf(file) !== "runtime" && this.present(file)) ? "installed-files" : "nothing";
  }

  private everythingBut(keepRuntime: RuntimeNeed): string[] {
    const folders = new Set(this.files.map((file) => file.path.split("/")[0]!));
    if (keepRuntime === "whole-folder") folders.delete("runtime");
    const kept = keepRuntime === "installed-files" ? this.files.filter((file) => groupOf(file) === "runtime").flatMap<{ path: string }>(installed).map((file) => this.file(file.path)) : [];
    return [...folders].map((folder) => this.file(folder)).filter(existsSync)
      .flatMap((folder) => readdirSync(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => !kept.includes(file));
  }

  has(relative: string): boolean {
    return existsSync(this.file(relative));
  }
}
