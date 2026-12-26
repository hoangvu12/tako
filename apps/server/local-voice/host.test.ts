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
import { localVoiceRoutes } from "./host.ts";
import { ModelStore, type ModelFile } from "./models.ts";
import type { VoiceProcess } from "./voice-process.ts";
import { encodeWav } from "./wav.ts";

const dirs: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const weights = Buffer.from("small model weights ".repeat(30));
const file = (name: string): ModelFile => ({ path: name, url: `https://models.example/${path.basename(name)}`, bytes: weights.length, sha256: createHash("sha256").update(weights).digest("hex") });

async function fixture(voiceFiles: readonly ModelFile[], held?: Promise<void>) {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-voice-host-"));
  dirs.push(dir);
  const calls: string[] = [];
  const engine: VoiceProcess = {
    neverCrashedOnThisVersion: () => true,
    warm: async () => { calls.push("warm"); },
    speak: async () => new Float32Array(0),
    transcribe: async () => "hello there",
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
  const routes = [localVoiceRoutes({ models, engine, runtimeAvailable: true, stopUsing: async () => {} })];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth, json, readBody });
    if (!handled) json(res, 404, {});
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls, dir, fetched };
}

describe("the voice's download", () => {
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

  it("hears a turn as soon as its hearing files are here, downloading nothing for it", async () => {
    const { base, dir, fetched } = await fixture(VOICE);
    finishedEarlier(dir, VOICE.slice(0, 2));
    const res = await fetch(`${base}/api/voice/local/transcribe`, { method: "POST", headers: { "content-type": "audio/wav" }, body: encodeWav(new Float32Array(16_000).fill(0.1), 16_000) });
    expect(await res.json()).toEqual({ text: "hello there" });
    expect(fetched).toEqual([]);
  });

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

  it("is removed from the disk after its process let go of it", async () => {
    const { base, dir, calls } = await fixture(VOICE);
    await ask(base, "POST", "/api/voice/local/prepare");
    await vi.waitFor(async () => expect(await voiceOf(base)).toMatchObject({ phase: "ready" }));
    expect(await ask(base, "DELETE", "/api/voice/local")).toMatchObject({ status: 200, body: { model: { phase: "missing" } } });
    expect(calls).toContain("stop");
    expect(filesIn(dir)).toEqual([]);
  });
});
