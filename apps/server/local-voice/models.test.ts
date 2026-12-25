import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { defaultModelDir, groupOf, isHearModel, MODEL_FILES, ModelStore, PARAKEET_FILES, RUNTIME_FILES, TOTAL_BYTES, type ModelFile } from "./models.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-voice-models-"));
  dirs.push(dir);
  return dir;
}

const body = Buffer.from("the weights of a very small model, repeated ".repeat(40));
const file: ModelFile = { path: "kokoro/test.bin", url: "https://models.example/test.bin", bytes: body.length, sha256: createHash("sha256").update(body).digest("hex") };

function server(opts: { honourRange?: boolean; corrupt?: boolean } = {}) {
  const calls: Array<string | undefined> = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string> | undefined)?.range;
    calls.push(range);
    const payload = opts.corrupt ? Buffer.from(body).fill(0x41) : body;
    if (range && opts.honourRange !== false) {
      const from = Number(/bytes=(\d+)-/.exec(range)![1]);
      return new Response(payload.subarray(from), { status: 206 });
    }
    return new Response(payload, { status: 200 });
  };
  return { calls, fetchImpl };
}

describe("ModelStore", () => {
  it("pins every file to a revision and a hash", () => {
    for (const entry of MODEL_FILES) {
      if (groupOf(entry) === "runtime") expect(entry.url).toMatch(/1\.31\.1|\/[0-9a-f]{64}\//);
      else expect(entry.url).toMatch(/\/[0-9a-f]{40}\//);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.bytes).toBeGreaterThan(0);
    }
    expect(TOTAL_BYTES).toBeLessThan(220 * 1024 * 1024);
  });

  it("downloads, verifies and reports ready", async () => {
    const dir = scratch();
    const { fetchImpl, calls } = server();
    const store = new ModelStore({ dir, fetchImpl, files: [file] });
    expect(store.status()).toEqual({ phase: "missing", hear: true, speak: false });
    await store.ensure();
    expect(store.status()).toEqual({ phase: "ready", hear: true, speak: true });
    expect(readFileSync(path.join(dir, file.path))).toEqual(body);
    expect(calls).toEqual([undefined]);
    await new ModelStore({ dir, fetchImpl, files: [file] }).ensure();
    expect(calls).toHaveLength(1);
  });

  it("resumes a part file where it stopped", async () => {
    const dir = scratch();
    mkdirSync(path.join(dir, "kokoro"), { recursive: true });
    writeFileSync(path.join(dir, `${file.path}.part`), body.subarray(0, 300));
    const { fetchImpl, calls } = server();
    const store = new ModelStore({ dir, fetchImpl, files: [file] });
    await store.ensure();
    expect(calls).toEqual(["bytes=300-"]);
    expect(readFileSync(path.join(dir, file.path))).toEqual(body);
  });

  it("starts over when the server ignores the range", async () => {
    const dir = scratch();
    mkdirSync(path.join(dir, "kokoro"), { recursive: true });
    writeFileSync(path.join(dir, `${file.path}.part`), body.subarray(0, 300));
    const { fetchImpl } = server({ honourRange: false });
    await new ModelStore({ dir, fetchImpl, files: [file] }).ensure();
    expect(readFileSync(path.join(dir, file.path))).toEqual(body);
  });

  it("never keeps a file whose contents do not match", async () => {
    const dir = scratch();
    const { fetchImpl } = server({ corrupt: true });
    const store = new ModelStore({ dir, fetchImpl, files: [file] });
    await expect(store.ensure()).rejects.toThrow(/did not match/);
    expect(store.status()).toMatchObject({ phase: "failed", offline: false });
    expect(store.has(file.path)).toBe(false);
  }, 20_000);

  it("keeps the multilingual hearing model out of the built-in set", () => {
    const builtIn = new Set(MODEL_FILES.map((entry) => entry.path));
    const own = PARAKEET_FILES.filter((entry) => !RUNTIME_FILES.includes(entry));
    for (const entry of own) {
      expect(builtIn.has(entry.path)).toBe(false);
      expect(groupOf(entry)).toBe("hear");
      expect(entry.url).toMatch(/\/resolve\/[0-9a-f]{40}\//);
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(own.map((entry) => path.basename(entry.path)).sort()).toEqual(["decoder_joint-model.int8.onnx", "encoder-model.int8.onnx", "nemo128.onnx", "vocab.txt"]);
    expect(TOTAL_BYTES).toBe(MODEL_FILES.reduce((sum, entry) => sum + entry.bytes, 0));
    expect(isHearModel("parakeet-v3")).toBe(true);
    expect(isHearModel("whisper")).toBe(false);
  });

  it("keeps the one file it needs from an archive, and counts the archive's own bytes", async () => {
    const dir = scratch();
    const library = Buffer.from("a native library ".repeat(500));
    mkdirSync(path.join(dir, "release", "lib"), { recursive: true });
    writeFileSync(path.join(dir, "release", "lib", "lib.so.1.31.1"), library);
    writeFileSync(path.join(dir, "release", "readme"), "not kept");
    execFileSync("tar", ["-czf", "release.tgz", "release"], { cwd: dir });
    const archive = readFileSync(path.join(dir, "release.tgz"));
    const packed: ModelFile = { path: "runtime/release.tgz", url: "https://models.example/release.tgz", bytes: archive.length, sha256: createHash("sha256").update(archive).digest("hex"), keepFromArchive: [{ from: "release/lib/lib.so.1.31.1", path: "runtime/lib.so.1", bytes: library.length }] };
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const store = new ModelStore({ dir, files: [packed, file], fetchImpl: async (url) => {
      if (url === packed.url) return new Response(archive, { status: 200 });
      await held;
      return new Response(body, { status: 200 });
    } });
    expect(store.ready("speak")).toBe(false);
    const running = store.ensure();
    await vi.waitFor(() => expect(store.status()).toMatchObject({ phase: "downloading", received: archive.length, total: archive.length + body.length }));
    release();
    await running;
    expect(readFileSync(path.join(dir, "runtime", "lib.so.1"))).toEqual(library);
    expect(readdirSync(path.join(dir, "runtime"))).toEqual(["lib.so.1"]);
    expect(new ModelStore({ dir, files: [packed, file] }).status().phase).toBe("ready");
  });

  it("says when there is no connection, gives up one that goes quiet, and can remove what that one left", async () => {
    const unplugged = new ModelStore({ dir: scratch(), files: [file], fetchImpl: async () => { throw new TypeError("fetch failed"); } });
    const quiet = new ModelStore({ dir: scratch(), files: [file], abortAfterSilentMs: 50, fetchImpl: async () => new Response(new ReadableStream({ start: (stream) => stream.enqueue(body.subarray(0, 100)) }), { status: 200 }) });
    await Promise.all([unplugged, quiet].map((store) => expect(store.ensure()).rejects.toThrow(/no connection/)));
    for (const store of [unplugged, quiet]) expect(store.status()).toMatchObject({ phase: "failed", offline: true });
    expect(quiet.has(`${file.path}.part`)).toBe(true);
    quiet.remove({ keepRuntime: "nothing" });
    expect(quiet.has(`${file.path}.part`)).toBe(false);
    expect(quiet.status()).toMatchObject({ phase: "missing" });
  }, 20_000);

  it("downloads the runtime once when both hearing models are asked for together, and leaves it when one is removed", async () => {
    const dir = scratch();
    const shared: ModelFile = { ...file, path: "runtime/shared.bin" };
    const { fetchImpl, calls } = server();
    const one = new ModelStore({ dir, fetchImpl, files: [shared, { ...file, path: "moonshine/a.bin" }] });
    const other = new ModelStore({ dir, fetchImpl, files: [shared, { ...file, path: "parakeet/b.bin" }] });
    await Promise.all([one.ensure(), other.ensure()]);
    expect(calls).toHaveLength(3);
    other.remove({ keepRuntime: "whole-folder" });
    expect(other.ready("hear")).toBe(false);
    expect(one.ready("hear")).toBe(true);
    rmSync(path.join(dir, shared.path));
    expect(one.status()).toMatchObject({ phase: "unfinished", hear: false });
  });

  it("removes a store's files, part files included, but not while it downloads", async () => {
    const dir = scratch();
    const { fetchImpl } = server();
    const hearing: ModelFile = { ...file, path: "parakeet/test.bin" };
    const store = new ModelStore({ dir, fetchImpl, files: [hearing] });
    await store.ensure();
    expect(store.ready("hear")).toBe(true);
    writeFileSync(path.join(dir, `${hearing.path}.part`), "x");
    store.remove({ keepRuntime: "whole-folder" });
    expect(store.ready("hear")).toBe(false);
    expect(store.has(`${hearing.path}.part`)).toBe(false);
    expect(store.status()).toEqual({ phase: "missing", hear: false, speak: true });
    let release: (value: Response) => void = () => {};
    const slow = new ModelStore({ dir, files: [hearing], fetchImpl: () => new Promise<Response>((resolve) => { release = resolve; }) });
    const running = slow.ensure();
    expect(() => slow.remove({ keepRuntime: "whole-folder" })).toThrow(/still running/);
    release(new Response(body, { status: 200 }));
    await running;
  });

  it("keeps models in the computer's cache, outside any workspace", () => {
    expect(defaultModelDir({}, "darwin")).toMatch(/Library[\\/]Caches[\\/]io\.github\.hoangvu12\.tako[\\/]voice$/);
    expect(defaultModelDir({ XDG_CACHE_HOME: "/c" }, "linux")).toBe(path.join("/c", "tako", "voice"));
    expect(defaultModelDir({ TAKO_VOICE_MODELS_DIR: "/m" }, "linux")).toBe("/m");
  });
});
