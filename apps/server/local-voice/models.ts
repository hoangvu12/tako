// Licenses: Kokoro-82M weights Apache-2.0 (hexgrad); Moonshine base English MIT (Useful Sensors); misaki lexicons
// Apache-2.0 (hexgrad); cmu_misaki_us.json Apache-2.0 (KittenML), derived from CMUdict (BSD-style). ONNX Runtime
// MIT (Microsoft).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, type WriteStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { createGunzip } from "node:zlib";

import { writeFileAtomic } from "../atomic.ts";

const run = promisify(execFile);

export interface ModelFile {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
  keepFromArchive?: readonly { from: string; path: string; bytes: number; isProgram?: true }[];
  unzipsTo?: { path: string; bytes: number; isProgram?: true };
}

const RUNTIME = "https://github.com/microsoft/onnxruntime/releases/download/v1.31.1";
const ADDON = "https://unpkg.com/onnxruntime-node@1.31.1/bin/napi-v6";
export const RUNTIME_ADDON = "runtime/onnxruntime_binding.node";

/** Microsoft's C++ runtime, which onnxruntime.dll and llama-server.exe need and Windows does not come with. Beside what needs it, it is found first. */
const CPP_RUNTIME = "https://download.visualstudio.microsoft.com/download/pr/45d3b8dd-bced-4b37-9974-142f748d710c/4aaf54db0bfc9435f7c3660e1a00237a4b556042bfeea64bde44c2e0194e6ee5/Microsoft.VC.14.44.17.14.CRT.Redist.X64.base.vsix";
export const cppRuntimeIn = (folder: string): ModelFile => {
  const library = (name: string, bytes: number) => ({ from: `Contents/VC/Redist/MSVC/14.44.35112/x64/Microsoft.VC143.CRT/${name}`, path: `${folder}/${name}`, bytes });
  return {
    path: `${folder}/cpp-runtime.vsix`, url: CPP_RUNTIME, bytes: 3224191, sha256: "4aaf54db0bfc9435f7c3660e1a00237a4b556042bfeea64bde44c2e0194e6ee5",
    keepFromArchive: [library("msvcp140.dll", 557728), library("msvcp140_1.dll", 35952), library("msvcp140_atomic_wait.dll", 50304), library("vcruntime140.dll", 124544), library("vcruntime140_1.dll", 49792)],
  };
};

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
    cppRuntimeIn("runtime"),
    { path: "runtime/onnxruntime.dll", url: `${ADDON}/win32/x64/onnxruntime.dll`, bytes: 31736672, sha256: "beb6e1edba0e74c132453fe4df113da2ea2b99ef8ea7dfc25696a872efd11c45" },
    { path: RUNTIME_ADDON, url: `${ADDON}/win32/x64/onnxruntime_binding.node`, bytes: 358200, sha256: "8d9f996ff7dcc60c4899aa87aa7abe07d806f9c314882f44a001d0fd8a23d16f" },
  ],
};

export const RUNTIME_FILES: readonly ModelFile[] = RUNTIMES[`${process.platform}-${process.arch}`] ?? [];

const KOKORO = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231";
const MOONSHINE = "https://huggingface.co/onnx-community/moonshine-base-ONNX/resolve/b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad";
const MISAKI = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data";
const KITTEN = "https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf";

const voice = (id: string, sha256: string): ModelFile => ({ path: `kokoro/voices/${id}.bin`, url: `${KOKORO}/voices/${id}.bin`, bytes: 522240, sha256 });

export const HEARING_FILES: readonly ModelFile[] = [
  { path: "moonshine/encoder_model_quantized.onnx", url: `${MOONSHINE}/onnx/encoder_model_quantized.onnx`, bytes: 20513063, sha256: "1dd9ab0a7f987113d30affcba5a068d11c8f90fa0223caa3e491ade431ad9751" },
  { path: "moonshine/decoder_model_merged_quantized.onnx", url: `${MOONSHINE}/onnx/decoder_model_merged_quantized.onnx`, bytes: 42498870, sha256: "cc9f3cd6698a369c6008b41aa60aa3fb3322e7f03c9bdf19d8e6b7200afca4f3" },
  { path: "moonshine/tokenizer.json", url: `${MOONSHINE}/tokenizer.json`, bytes: 3761754, sha256: "7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f" },
];

export const SPEAKING_FILES: readonly ModelFile[] = [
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

const totalOf = (files: readonly ModelFile[]) => files.reduce((sum, file) => sum + file.bytes, 0);

export const TOTAL_BYTES = totalOf(MODEL_FILES);

export type ModelGroup = "hear" | "speak";

export function groupOf(file: ModelFile): ModelGroup | "runtime" {
  if (file.path.startsWith("runtime/")) return "runtime";
  return file.path.startsWith("moonshine/") ? "hear" : "speak";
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
  | { phase: "ready"; hear: boolean; speak: boolean }
  | { phase: "failed"; error: string; offline: boolean; received: number; total: number; hear: boolean; speak: boolean };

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

const installed = (file: ModelFile): readonly { path: string; bytes: number }[] => file.unzipsTo ? [file.unzipsTo] : file.keepFromArchive ?? [file];

export const placesOf = (file: ModelFile) => [`${file.path}.part`, ...installed(file).flatMap(({ path: kept }) => [kept, `${kept}.unpacked`])];

const KEPT = "kept";

interface Transfer {
  done: Promise<void>;
  stopping: AbortController;
  waiting: number;
}

const transfers = new Map<string, Transfer>();
const downloading = new Set<ModelStore>();

const isLink = (file: string) => lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

function realFolderOf(file: string): string {
  const folder = path.dirname(file);
  return existsSync(folder) || isLink(folder) ? realpathSync(folder) : path.join(realFolderOf(folder), path.basename(folder));
}

/** Windows' own tar reads zip archives too; a tar from elsewhere on PATH may not. It can't open a path with letters outside the
 * system's code page (bsdtar on Windows Server 2025). */
const TAR = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

export class ModelStore {
  readonly dir: string;
  private running: { stopping: AbortController; done: Promise<void> } | null = null;
  private failure: { error: string; offline: boolean } | null = null;
  private readonly fetchImpl: Fetch;
  private readonly own: readonly ModelFile[];
  private readonly files: readonly ModelFile[];
  private readonly ownsWholeFolders: boolean;
  private readonly abortAfterSilentMs: number;

  constructor({ dir = defaultModelDir(), fetchImpl = fetch, files = MODEL_FILES, shared = [], ownsWholeFolders = true, abortAfterSilentMs = 15_000 }: {
    dir?: string;
    fetchImpl?: Fetch;
    files?: readonly ModelFile[];
    shared?: readonly ModelFile[];
    ownsWholeFolders?: boolean;
    abortAfterSilentMs?: number;
  } = {}) {
    this.abortAfterSilentMs = abortAfterSilentMs;
    this.dir = path.resolve(dir);
    this.fetchImpl = fetchImpl;
    this.own = files;
    this.files = [...files, ...shared];
    this.ownsWholeFolders = ownsWholeFolders;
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

  status(): DownloadState {
    const hear = this.ready("hear");
    const speak = this.ready("speak");
    const progress = { received: this.received(), total: totalOf(this.files), hear, speak };
    if (this.running) return { phase: "downloading", ...progress };
    if (hear && speak) return { phase: "ready", hear, speak };
    if (this.failure) return { phase: "failed", ...this.failure, ...progress };
    return this.isEmpty() ? { phase: "missing", hear, speak } : { phase: "unfinished", ...progress };
  }

  isDownloading(): boolean {
    return this.running !== null;
  }

  isEmpty(): boolean {
    return this.filesHere().length === 0;
  }

  receivedOf(file: ModelFile): number {
    return this.present(file) ? file.bytes : Math.min(sizeOf(`${this.file(file.path)}.part`), file.bytes);
  }

  received(): number {
    return this.files.reduce((sum, file) => sum + this.receivedOf(file), 0);
  }

  ensure(after?: Promise<void>): Promise<void> {
    if (this.running) return this.running.done;
    this.failure = null;
    const stopping = new AbortController();
    const done = this.download(stopping.signal, after).finally(() => {
      if (this.running?.stopping === stopping) this.rest();
    });
    this.running = { stopping, done };
    downloading.add(this);
    return done;
  }

  private rest(): void {
    this.running = null;
    downloading.delete(this);
  }

  private async download(signal: AbortSignal, after?: Promise<void>): Promise<void> {
    try {
      if (after) await after;
      for (const file of this.files) await this.fetchTogether(file, signal);
      signal.throwIfAborted();
    } catch (error) {
      if (signal.aborted) throw new Error("the download was cancelled", { cause: error });
      this.failure = { error: error instanceof Error ? error.message : String(error), offline: error instanceof Unreachable };
      throw error;
    }
  }

  private async fetchTogether(file: ModelFile, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    const target = this.file(file.path);
    const current = transfers.get(target);
    if (current?.stopping.signal.aborted) {
      await current.done.catch(() => undefined);
      return this.fetchTogether(file, signal);
    }
    const transfer = current ?? this.startTransfer(file, target);
    transfer.waiting += 1;
    const cancelled = new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
    try {
      await Promise.race([transfer.done, cancelled]);
    } finally {
      transfer.waiting -= 1;
      if (transfer.waiting === 0) {
        transfer.stopping.abort();
        await transfer.done.catch(() => undefined);
      }
    }
  }

  private startTransfer(file: ModelFile, target: string): Transfer {
    const stopping = new AbortController();
    const done = this.fetchFile(file, stopping.signal).finally(() => transfers.delete(target));
    const transfer = { done, stopping, waiting: 0 };
    transfers.set(target, transfer);
    return transfer;
  }

  private refuseOutside(file: string): void {
    const inside = path.relative(realpathSync(this.dir), realFolderOf(file));
    if (inside === ".." || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error(`${path.relative(this.dir, file)} is outside the voice folder`);
  }

  private prepareToWrite(relatives: readonly string[]): void {
    mkdirSync(this.dir, { recursive: true });
    for (const file of relatives.map((relative) => this.file(relative))) {
      this.refuseOutside(file);
      if (isLink(file)) throw new Error(`${path.relative(this.dir, file)} is a link to a file that may be outside the voice folder`);
      mkdirSync(path.dirname(file), { recursive: true });
    }
  }

  private async fetchFile(file: ModelFile, signal: AbortSignal): Promise<void> {
    if (this.present(file)) return;
    this.prepareToWrite(placesOf(file));
    const target = this.file(file.path);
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
    let written: WriteStream | undefined;
    try {
      const res = await this.fetchImpl(file.url, { headers: have ? { range: `bytes=${have}-` } : {}, redirect: "follow", signal });
      if (!res.ok || !res.body) throw new Error(`downloading ${path.basename(file.path)} failed (${res.status})`);
      // A server that ignores Range answers 200 with the whole file.
      const append = have > 0 && res.status === 206;
      const body = Readable.fromWeb(res.body as never).on("data", () => timer.refresh());
      written = createWriteStream(part, { flags: append ? "a" : "w" });
      await pipeline(body, written, { signal });
    } catch (error) {
      // fetch reports every network failure, before or during the body, as a TypeError.
      if (quiet.signal.aborted || error instanceof TypeError) throw new Unreachable(`downloading ${path.basename(file.path)} failed: no connection`, { cause: error });
      throw error;
    } finally {
      clearTimeout(timer);
      if (written && !written.closed) await once(written, "close");
    }
  }

  private async keep(file: ModelFile, part: string, target: string): Promise<void> {
    if (file.unzipsTo) {
      const whole = this.file(file.unzipsTo.path);
      await pipeline(createReadStream(part), createGunzip(), createWriteStream(`${whole}.unpacked`, { mode: file.unzipsTo.isProgram ? 0o755 : 0o644 }));
      renameSync(`${whole}.unpacked`, whole);
      return rmSync(part, { force: true });
    }
    if (!file.keepFromArchive) return renameSync(part, target);
    for (const { from, path: kept, bytes, isProgram } of file.keepFromArchive) {
      const { stdout } = await run(TAR, ["-xOf", path.basename(part), from], { cwd: path.dirname(part), encoding: "buffer", maxBuffer: bytes + 1 });
      const unpacked = `${this.file(kept)}.unpacked`;
      await writeFile(unpacked, stdout, { mode: isProgram ? 0o755 : 0o644 });
      renameSync(unpacked, this.file(kept));
    }
    rmSync(part, { force: true });
  }

  async stopDownload(): Promise<void> {
    this.failure = null;
    const { running } = this;
    if (!running) return;
    this.rest();
    running.stopping.abort();
    await running.done.catch(() => undefined);
  }

  remove(): void {
    if (this.running) throw new Error("the download is still running");
    const kept = this.keptFiles();
    this.delete(this.filesHere().filter((file) => !kept.has(file)));
    this.failure = null;
  }

  delete(files: readonly string[]): void {
    const wanted = this.wantedByOtherDownloads();
    const here = files.filter((file) => !wanted.has(file) && lstatSync(file, { throwIfNoEntry: false }));
    for (const file of here) this.refuseOutside(file);
    for (const file of here) rmSync(file, { force: true });
  }

  isWantedByOtherDownloads(): boolean {
    const wanted = this.wantedByOtherDownloads();
    return this.own.flatMap(placesOf).some((relative) => wanted.has(this.file(relative)));
  }

  places(): string[] {
    return this.files.flatMap(placesOf).map((relative) => this.file(relative));
  }

  recordOf(id: string): string {
    return this.file(`${KEPT}/${id}`);
  }

  keepFromTheWholeVoice(id: string): void {
    this.write(`${KEPT}/${id}`, this.files.flatMap((file) => installed(file).map((one) => one.path)).join("\n"));
  }

  write(relative: string, text: string): void {
    this.prepareToWrite([relative]);
    writeFileAtomic(this.file(relative), text);
  }

  private keptFiles(): Set<string> {
    const folder = this.file(KEPT);
    if (!existsSync(folder)) return new Set();
    return new Set(readdirSync(folder).flatMap((id) => readFileSync(path.join(folder, id), "utf8").split("\n")).map((relative) => this.file(relative)));
  }

  private wantedByOtherDownloads(): Set<string> {
    return new Set([...downloading].filter((store) => store !== this).flatMap((store) => store.places()));
  }

  private filesHere(): string[] {
    if (!this.ownsWholeFolders) return this.own.flatMap(placesOf).map((relative) => this.file(relative)).filter(existsSync);
    const folders = new Set(this.own.map((file) => file.path.split("/")[0]!));
    return [...folders].map((folder) => this.file(folder)).filter(existsSync)
      .flatMap((folder) => readdirSync(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
  }

  has(relative: string): boolean {
    return existsSync(this.file(relative));
  }
}
