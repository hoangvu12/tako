import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { dispatchRoutes } from "../routes/table.ts";
import { hearStateOf, localVoiceRoutes, MOONSHINE_BYTES, PARAKEET_BYTES } from "./host.ts";
import { ModelStore, PARAKEET_FILES, PARAKEET_LANGUAGES, RUNTIME_FILES, type ModelFile } from "./models.ts";
import type { VoiceProcess } from "./voice-process.ts";
import { encodeWav } from "./wav.ts";

const dirs: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const weights = Buffer.from("multilingual weights ".repeat(30));
const fakeFile = (name: string): ModelFile => ({ path: `parakeet/${name}`, url: `https://models.example/${name}`, bytes: weights.length, sha256: createHash("sha256").update(weights).digest("hex") });

async function fixture(voiceFiles: readonly ModelFile[] = [], held?: Promise<void>, otherModel: readonly ModelFile[] = [fakeFile("encoder.onnx"), fakeFile("vocab.txt")]) {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-voice-host-"));
  dirs.push(dir);
  const calls: string[] = [];
  const engine: VoiceProcess = {
    neverCrashedOnThisVersion: () => true,
    warm: async () => { calls.push("warm"); },
    speak: async () => new Float32Array(0),
    transcribe: async (_samples, model) => { calls.push(`transcribe:${model}`); return "olá"; },
    warmHear: async (model) => { calls.push(`warmHear:${model}`); },
    unload: async (model) => { calls.push(`unload:${model}`); },
    stop: async () => { calls.push("stop"); },
  };
  const fetched: string[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    fetched.push(url);
    if (!held || !url.endsWith("late.onnx")) return new Response(weights, { status: 200 });
    return new Response(new ReadableStream({ start(stream) {
      stream.enqueue(weights.subarray(0, 100));
      init?.signal?.addEventListener("abort", () => stream.error(init.signal!.reason));
      void held.then(() => { stream.enqueue(weights.subarray(100)); stream.close(); });
    } }), { status: 200 });
  };
  const models = new ModelStore({ dir, files: voiceFiles, fetchImpl });
  const parakeet = new ModelStore({ dir, files: otherModel, fetchImpl });
  const routes = [localVoiceRoutes({ models, parakeet, engine, runtimeAvailable: true })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth, json, readBody });
    if (!handled) json(res, 404, {});
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls, dir, fetched, parakeet };
}

describe("the built-in voice's hearing models", () => {
  it("downloads the multilingual model only when asked, hears with it, and deletes it", async () => {
    const { base, calls, fetched, parakeet } = await fixture();
    const listed = async () => ((await (await fetch(`${base}/api/voice/local/hear`)).json()) as { models: Array<{ id: string; bytes: number; languages: unknown; state: unknown }> }).models;
    expect((await listed())[1]).toMatchObject({ id: "parakeet-v3", languages: PARAKEET_LANGUAGES, state: { phase: "missing" } });
    expect(fetched).toEqual([]);
    const wav = encodeWav(new Float32Array(16_000).fill(0.1), 16_000);
    const hear = (model: string) => fetch(`${base}/api/voice/local/transcribe?model=${model}&language=pt`, { method: "POST", headers: { "content-type": "audio/wav" }, body: wav });
    expect((await hear("parakeet-v3")).status).toBe(409);

    const prepared = await fetch(`${base}/api/voice/local/hear/prepare`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "parakeet-v3", wait: true }) });
    expect(await prepared.json()).toEqual({ state: { phase: "ready" } });
    expect(fetched).toEqual(["https://models.example/encoder.onnx", "https://models.example/vocab.txt"]);
    expect(calls).toEqual(["warmHear:parakeet-v3"]);

    const heard = await hear("parakeet-v3");
    expect(await heard.json()).toEqual({ text: "olá" });
    expect(calls.at(-1)).toBe("transcribe:parakeet-v3");

    expect((await fetch(`${base}/api/voice/local/hear/parakeet-v3`, { method: "DELETE" })).status).toBe(200);
    expect(calls.at(-1)).toBe("unload:parakeet-v3");
    expect(parakeet.ready("hear")).toBe(false);
    expect((await listed())[1]!.state).toEqual({ phase: "missing" });
  });

  it("keeps hearing English with the default model, never needing the multilingual one", async () => {
    const { base, calls, fetched } = await fixture();
    const wav = encodeWav(new Float32Array(16_000).fill(0.1), 16_000);
    const res = await fetch(`${base}/api/voice/local/transcribe`, { method: "POST", headers: { "content-type": "audio/wav" }, body: wav });
    expect(res.status).toBe(200);
    expect(calls).toEqual(["transcribe:moonshine-base"]);
    expect(fetched).toEqual([]);
  });

  it("reports each model's real download size", () => {
    expect(PARAKEET_BYTES).toBe(PARAKEET_FILES.reduce((sum, file) => sum + file.bytes, 0));
    expect(MOONSHINE_BYTES - RUNTIME_FILES.reduce((sum, file) => sum + file.bytes, 0)).toBe(20513063 + 42498870 + 3761754);
  });

  it("gives one hearing model its own share of a shared download", () => {
    expect(hearStateOf({ phase: "downloading", received: 90, total: 200, hear: false, speak: false }, false, 60)).toEqual({ phase: "downloading", received: 60, total: 60 });
    expect(hearStateOf({ phase: "downloading", received: 90, total: 200, hear: true, speak: false }, true, 60)).toEqual({ phase: "ready" });
    expect(hearStateOf({ phase: "failed", error: "offline", offline: true, received: 0, total: 200, hear: false, speak: false }, false, 60)).toEqual({ phase: "failed", error: "offline" });
    expect(hearStateOf({ phase: "missing", hear: false, speak: false }, false, 60)).toEqual({ phase: "missing" });
  });
});

describe("the voice's download", () => {
  const file = (name: string): ModelFile => ({ ...fakeFile(path.basename(name)), path: name });
  const VOICE = [file("runtime/library.bin"), file("moonshine/ears.onnx"), file("kokoro/late.onnx")];
  const filesIn = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map(({ name }) => name).sort();
  const voiceOf = async (base: string) => (await (await fetch(`${base}/api/voice/local`)).json() as { model: { phase: string; received?: number; total?: number } }).model;
  const ask = async (base: string, method: string, address: string) => {
    const answer = await fetch(`${base}${address}`, { method, ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: "{}" } : {}) });
    return { status: answer.status, body: await answer.json() };
  };

  const finishedEarlier = (dir: string, files: readonly ModelFile[]) => {
    for (const { path: finished } of files) {
      mkdirSync(path.join(dir, path.dirname(finished)), { recursive: true });
      writeFileSync(path.join(dir, finished), weights);
    }
  };

  it("starts only when asked, counts bytes, and leaves nothing behind when cancelled", async () => {
    const { base, dir, fetched, calls } = await fixture(VOICE, new Promise(() => {}));
    expect(await voiceOf(base)).toMatchObject({ phase: "missing" });
    expect(fetched).toEqual([]);
    expect((await ask(base, "POST", "/api/voice/local/prepare")).body).toMatchObject({ model: { phase: "downloading" } });
    await vi.waitFor(async () => expect(await voiceOf(base)).toMatchObject({ phase: "downloading", received: weights.length * 2 + 100, total: weights.length * 3 }));
    expect((await ask(base, "DELETE", "/api/voice/local")).status).toBe(409);
    expect(await ask(base, "POST", "/api/voice/local/cancel")).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
    expect(filesIn(dir)).toEqual([]);
    expect(calls).not.toContain("warm");
  });

  it("leaves nothing behind when cancelled after an earlier download was cut short", async () => {
    const { base, dir } = await fixture(VOICE, new Promise(() => {}));
    finishedEarlier(dir, VOICE.slice(0, 2));
    expect((await ask(base, "POST", "/api/voice/local/prepare")).body).toMatchObject({ model: { phase: "downloading" } });
    expect(await ask(base, "POST", "/api/voice/local/cancel")).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
    expect(filesIn(dir)).toEqual([]);
  });

  it("keeps what the other hearing model needs when cancelled", async () => {
    const { base, dir, parakeet } = await fixture(VOICE, new Promise(() => {}));
    finishedEarlier(dir, VOICE.slice(0, 1));
    await parakeet.ensure();
    expect(await voiceOf(base)).toMatchObject({ phase: "missing" });
    await ask(base, "POST", "/api/voice/local/prepare");
    expect(await ask(base, "POST", "/api/voice/local/cancel")).toMatchObject({ body: { model: { phase: "missing" } } });
    expect(filesIn(dir)).toEqual(["encoder.onnx", "library.bin", "vocab.txt"]);
  });

  describe.each([
    ["cancelled", "POST", "/api/voice/local/cancel"],
    ["removed", "DELETE", "/api/voice/local"],
  ])("when %s", (_what, method, address) => {
    const LEFT = ["runtime/library.bin.unpacked", "runtime/unheard-of", "moonshine/deeper/unheard-of", "kokoro/unheard-of"];
    const strangersIn = (dir: string) => {
      for (const left of LEFT) {
        mkdirSync(path.join(dir, path.dirname(left)), { recursive: true });
        writeFileSync(path.join(dir, left), "left");
      }
    };

    it("leaves no file in the voice's folders, not even one nobody knows about, and touches nothing beside them", async () => {
      const { base, dir } = await fixture(VOICE);
      strangersIn(dir);
      writeFileSync(path.join(dir, "runtime-crashed.json"), "{}");
      expect(await voiceOf(base)).toMatchObject({ phase: "unfinished" });
      expect(await ask(base, method, address)).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
      expect(filesIn(dir)).toEqual(["runtime-crashed.json"]);
    });

    it("keeps only what the other installed hearing model needs", async () => {
      const { base, dir, parakeet } = await fixture(VOICE);
      finishedEarlier(dir, VOICE.slice(0, 2));
      strangersIn(dir);
      await parakeet.ensure();
      expect(await ask(base, method, address)).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
      expect(filesIn(dir)).toEqual(["encoder.onnx", "library.bin", "vocab.txt"]);
    });

    it("leaves the shared folder alone while the other hearing model is downloading into it", async () => {
      const late = file("parakeet/late.onnx");
      const { base, dir, parakeet } = await fixture(VOICE, new Promise(() => {}), [late]);
      strangersIn(dir);
      void parakeet.ensure().catch(() => {});
      await ask(base, method, address);
      await vi.waitFor(() => expect(filesIn(dir)).toEqual(["late.onnx.part", "library.bin.unpacked", "unheard-of"]));
      await parakeet.stopDownload();
    });
  });

  it.each([
    ["a whole file", "moonshine/ears.onnx", weights.length],
    ["part of a file", "moonshine/ears.onnx.part", 100],
  ])("says how much is here when a cut-short download left %s, and clears it on cancel without downloading again", async (_what, left, bytes) => {
    const { base, dir, fetched, calls } = await fixture(VOICE);
    mkdirSync(path.join(dir, "moonshine"));
    writeFileSync(path.join(dir, left), weights.subarray(0, bytes));
    expect(await voiceOf(base)).toMatchObject({ phase: "unfinished", received: bytes, total: weights.length * 3 });
    expect(await ask(base, "POST", "/api/voice/local/cancel")).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
    expect(filesIn(dir)).toEqual([]);
    expect(calls).toEqual(["stop"]);
    expect(fetched).toEqual([]);
  });

  it("stays when a cancel arrives after it was already whole", async () => {
    const { base, dir } = await fixture(VOICE);
    finishedEarlier(dir, VOICE);
    expect(await ask(base, "POST", "/api/voice/local/cancel")).toMatchObject({ status: 200, body: { model: { phase: "ready" } } });
    expect(filesIn(dir)).toHaveLength(VOICE.length);
  });

  it("can be cancelled and asked for again", async () => {
    let arrive: () => void = () => {};
    const { base } = await fixture(VOICE, new Promise<void>((done) => { arrive = done; }));
    await ask(base, "POST", "/api/voice/local/prepare");
    await ask(base, "POST", "/api/voice/local/cancel");
    arrive();
    await ask(base, "POST", "/api/voice/local/prepare");
    await vi.waitFor(async () => expect(await voiceOf(base)).toMatchObject({ phase: "ready" }));
  });

  it("is removed from the disk after its process let go of it, except what the other hearing model needs", async () => {
    const { base, dir, calls } = await fixture(VOICE);
    await ask(base, "POST", "/api/voice/local/prepare");
    await vi.waitFor(async () => expect(await voiceOf(base)).toMatchObject({ phase: "ready" }));
    await fetch(`${base}/api/voice/local/hear/prepare`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "parakeet-v3", wait: true }) });
    expect(await ask(base, "DELETE", "/api/voice/local")).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
    expect(calls).toContain("stop");
    expect(filesIn(dir)).toEqual(["encoder.onnx", "library.bin", "vocab.txt"]);
    await fetch(`${base}/api/voice/local/hear/parakeet-v3`, { method: "DELETE" });
    await ask(base, "DELETE", "/api/voice/local");
    expect(filesIn(dir)).toEqual([]);
  });
});
