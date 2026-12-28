import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { defaultModelDir, groupOf, MODEL_FILES, ModelStore, TOTAL_BYTES, type ModelFile } from "./models.ts";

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

  it("unzips a file that comes zipped, and keeps only the unzipped one", async () => {
    const dir = scratch(), zip = gzipSync(body);
    const zipped: ModelFile = { path: "tinyasr/en.tzf.gz", url: "https://models.example/en.tzf.gz", bytes: zip.length, sha256: createHash("sha256").update(zip).digest("hex"), unzipsTo: { path: "tinyasr/en.tzf", bytes: body.length } };
    const store = new ModelStore({ dir, files: [zipped], fetchImpl: async () => new Response(zip, { status: 200 }) });
    await store.ensure();
    expect(readdirSync(path.join(dir, "tinyasr"))).toEqual(["en.tzf"]);
    expect(readFileSync(path.join(dir, "tinyasr/en.tzf"))).toEqual(body);
    expect(store.status()).toMatchObject({ phase: "ready" });
  });

  it("says when there is no connection, gives up one that goes quiet, and can remove what that one left", async () => {
    const unplugged = new ModelStore({ dir: scratch(), files: [file], fetchImpl: async () => { throw new TypeError("fetch failed"); } });
    const quiet = new ModelStore({ dir: scratch(), files: [file], abortAfterSilentMs: 50, fetchImpl: async () => new Response(new ReadableStream({ start: (stream) => stream.enqueue(body.subarray(0, 100)) }), { status: 200 }) });
    await Promise.all([unplugged, quiet].map((store) => expect(store.ensure()).rejects.toThrow(/no connection/)));
    for (const store of [unplugged, quiet]) expect(store.status()).toMatchObject({ phase: "failed", offline: true });
    expect(quiet.has(`${file.path}.part`)).toBe(true);
    quiet.remove();
    expect(quiet.has(`${file.path}.part`)).toBe(false);
    expect(quiet.status()).toMatchObject({ phase: "missing" });
  }, 20_000);

  it("cannot hear once its runtime is gone, though the hearing model is still here", async () => {
    const dir = scratch();
    const runtime: ModelFile = { ...file, path: "runtime/library.bin" };
    const store = new ModelStore({ dir, fetchImpl: server().fetchImpl, files: [runtime, { ...file, path: "moonshine/a.bin" }] });
    await store.ensure();
    rmSync(path.join(dir, runtime.path));
    expect(store.status()).toMatchObject({ phase: "unfinished", hear: false });
  });

  it("removes a store's files, part files included, but not while it downloads", async () => {
    const dir = scratch();
    const { fetchImpl } = server();
    const hearing: ModelFile = { ...file, path: "moonshine/test.bin" };
    const store = new ModelStore({ dir, fetchImpl, files: [hearing] });
    await store.ensure();
    expect(store.ready("hear")).toBe(true);
    writeFileSync(path.join(dir, `${hearing.path}.part`), "x");
    store.remove();
    expect(store.ready("hear")).toBe(false);
    expect(store.has(`${hearing.path}.part`)).toBe(false);
    expect(store.status()).toEqual({ phase: "missing", hear: false, speak: true });
    let release: (value: Response) => void = () => {};
    const slow = new ModelStore({ dir, files: [hearing], fetchImpl: () => new Promise<Response>((resolve) => { release = resolve; }) });
    const running = slow.ensure();
    expect(() => slow.remove()).toThrow(/still running/);
    release(new Response(body, { status: 200 }));
    await running;
  });

  it("keeps models in the computer's cache, outside any workspace", () => {
    expect(defaultModelDir({}, "darwin")).toMatch(/Library[\\/]Caches[\\/]io\.github\.hoangvu12\.tako[\\/]voice$/);
    expect(defaultModelDir({ XDG_CACHE_HOME: "/c" }, "linux")).toBe(path.join("/c", "tako", "voice"));
    expect(defaultModelDir({ TAKO_VOICE_MODELS_DIR: "/m" }, "linux")).toBe("/m");
  });
});
