import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { dispatchRoutes } from "../routes/table.ts";
import { localVoiceRoutes, voiceHere } from "./host.ts";
import { ModelStore, type ModelFile } from "./models.ts";
import { KOKORO, LocalShelf, MOONSHINE, PHONON, TINYASR, type LocalModel } from "./shelf.ts";
import type { VoiceProcess } from "./voice-process.ts";
import { encodeWav } from "./wav.ts";

const dirs: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => { server.closeAllConnections(); server.close(done); })));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SIZE = 40_000;
const HALF = SIZE / 2;
const contentsOf = (name: string) => Buffer.alloc(SIZE, `${name} `);
const PROGRAM = "runtime/library.bin", HEARING = "moonshine/model.bin", SPEAKING = "kokoro/model.bin", ENGLISH = "tinyasr/english.bin", PHONONS = "phonon/model.bin";

async function listening(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return (server.address() as AddressInfo).port;
}

async function fileServer() {
  const asked: Array<{ name: string; from: number }> = [];
  const halfOnly = new Set<string>();
  const waiting = new Map<string, () => void>();
  const cutOff = new Set<string>();
  const breaking = new Map<string, () => void>();
  let broken = false;
  const port = await listening(createServer((req, res) => {
    const name = req.url!.slice(1), from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0), contents = broken ? Buffer.alloc(SIZE, "?") : contentsOf(name);
    asked.push({ name, from });
    res.writeHead(from ? 206 : 200, { "content-length": SIZE - from });
    if (cutOff.has(name)) {
      if (from >= HALF) return void res.socket?.end();
      res.write(contents.subarray(from, HALF));
      return void breaking.set(name, () => res.socket?.end());
    }
    if (!halfOnly.has(name)) return res.end(contents.subarray(from));
    res.write(contents.subarray(from, HALF));
    waiting.set(name, () => res.end(contents.subarray(Math.max(from, HALF))));
  }));
  return {
    file: (name: string): ModelFile => ({ path: name, url: `http://127.0.0.1:${port}/${name}`, bytes: SIZE, sha256: createHash("sha256").update(contentsOf(name)).digest("hex") }),
    asked,
    sendsBrokenFiles: () => { broken = true; },
    sendsGoodFiles: () => { broken = false; },
    stopHalfway: (name: string) => halfOnly.add(name),
    breakOffHalfway: (name: string) => cutOff.add(name),
    breakOffNow: (name: string) => breaking.get(name)?.(),
    sendWhole: (name: string) => cutOff.delete(name),
    sendRest: (name: string) => {
      halfOnly.delete(name);
      waiting.get(name)?.();
    },
  };
}

interface Listed { id: string; bytes: number; bytesLeft: number; state: { phase: string; received?: number; offline?: boolean }; runsOn: readonly { path: string; bytes: number; bytesLeft: number }[] }
interface Answer { program: { bytes: number }; model: { phase: string; received?: number; total?: number; hear?: boolean; speak?: boolean }; models: Listed[] }

async function voiceOnThisComputer({ runsTinyAsrAndPhonon = false } = {}) {
  const files = await fileServer();
  const dir = mkdtempSync(path.join(tmpdir(), "tako-voice-host-"));
  dirs.push(dir);
  const program = [files.file(PROGRAM)];
  const shelved: LocalModel[] = [{ ...MOONSHINE, files: [files.file(HEARING)], needs: [program] }, { ...KOKORO, files: [files.file(SPEAKING)], needs: [program] }];
  const better: LocalModel[] = [{ ...TINYASR.find(({ languages }) => languages.includes("en"))!, files: [files.file(ENGLISH)], needs: [[files.file("tinyasr/program.bin")]] }, { ...PHONON, files: [files.file(PHONONS)], needs: [[files.file("phonon/program.bin")]] }];
  const calls: string[] = [];
  const engine: VoiceProcess = {
    neverCrashedOnThisVersion: () => true,
    warm: async () => { calls.push("warm"); },
    speak: async () => new Float32Array(0),
    transcribe: async () => "hello there",
    stop: async () => { calls.push("stop"); },
  };
  const models = new ModelStore({ dir, files: [...program, ...shelved.flatMap((model) => model.files)] });
  if (runsTinyAsrAndPhonon) shelved.push(...better);
  const shelf = new LocalShelf({ dir, models: shelved });
  const routes = [localVoiceRoutes({ models, shelved, shelf, engine, toPick: () => voiceHere({ models, shelf, shelved, spoken: { ofCalls: "auto" }, runtimeWorks: true }), stopUsing: async () => { calls.push("stopped using"); } })];
  const port = await listening(createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] } as RequestAuth, json, readBody });
    if (!handled) json(res, 404, {});
  }));
  const base = `http://127.0.0.1:${port}/api/voice/local`;
  const ask = async (method: string, at = "", body?: unknown) => {
    const answer = await fetch(`${base}${at}`, { method, ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) } : {}) });
    return { status: answer.status, ...(await answer.json() as Answer) };
  };
  const now = async () => {
    const { model, models: [hearing, speaking] } = await ask("GET");
    return { voice: model, hearing: hearing!, speaking: speaking! };
  };
  const filesHere = () => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")).sort();
  const arrivedEarlier = (name: string, bytes = SIZE) => {
    mkdirSync(path.join(dir, path.dirname(name)), { recursive: true });
    writeFileSync(path.join(dir, bytes === SIZE ? name : `${name}.part`), contentsOf(name).subarray(0, bytes));
  };
  const download = (model: string) => ask("POST", "/prepare", { model, wait: true });
  const contentsHere = (name: string) => readFileSync(path.join(dir, name));
  return { base, files, calls, ask, now, filesHere, contentsHere, arrivedEarlier, download, eventually: (seen: () => Promise<void>) => vi.waitFor(seen, { timeout: 10_000 }) };
}

describe("one model on this computer", () => {
  it("has the size of its own files, with what it runs on counted apart", async () => {
    const { now } = await voiceOnThisComputer();
    const own = { bytes: SIZE, bytesLeft: SIZE, state: { phase: "missing" }, runsOn: [{ path: PROGRAM, bytes: SIZE, bytesLeft: SIZE }] };
    expect(await now()).toMatchObject({ hearing: { id: "moonshine", ...own }, speaking: { id: "kokoro", ...own } });
  });

  it("downloads by its name, says how far its own files are, deletes what arrived on Cancel and is removed when asked", async () => {
    const { files, ask, now, filesHere, download, eventually } = await voiceOnThisComputer();
    files.stopHalfway(HEARING);
    expect((await ask("POST", "/prepare", { model: "moonshine" })).status).toBe(202);
    await eventually(async () => expect(await now()).toMatchObject({
      hearing: { bytes: SIZE, bytesLeft: HALF, state: { phase: "downloading", received: HALF }, runsOn: [{ bytesLeft: SIZE }] },
      speaking: { bytesLeft: SIZE, state: { phase: "missing" } },
      voice: { phase: "downloading", received: HALF, total: 3 * SIZE },
    }));
    expect((await ask("DELETE", "?model=moonshine")).status).toBe(409);
    expect((await ask("POST", "/cancel", { model: "moonshine" })).models[0]).toMatchObject({ bytesLeft: SIZE, state: { phase: "missing" } });
    expect(filesHere()).toEqual([]);

    files.sendRest(HEARING);
    expect((await download("moonshine")).models[0]).toMatchObject({ bytesLeft: 0, state: { phase: "ready" }, runsOn: [{ bytesLeft: 0 }] });
    expect(filesHere()).toEqual(["kept/moonshine", HEARING, PROGRAM]);
    expect((await ask("GET")).program).toEqual({ bytes: SIZE });
    expect((await ask("DELETE", "?model=moonshine")).models[0]).toMatchObject({ bytesLeft: SIZE, state: { phase: "missing" } });
    expect(filesHere()).toEqual([]);
  });

  it("counts none of what it runs on as its own when another model brought that earlier", async () => {
    const { files, ask, now, download, eventually } = await voiceOnThisComputer();
    await download("kokoro");
    files.stopHalfway(HEARING);
    await ask("POST", "/prepare", { model: "moonshine" });
    await eventually(async () => expect(await now()).toMatchObject({
      hearing: { bytesLeft: HALF, state: { phase: "downloading", received: HALF }, runsOn: [{ bytesLeft: 0 }] },
      speaking: { bytesLeft: 0, state: { phase: "ready" } },
      voice: { phase: "downloading", received: 2 * SIZE + HALF, total: 3 * SIZE, hear: false, speak: true },
    }));
    expect(files.asked.filter(({ name }) => name === PROGRAM)).toHaveLength(1);
  });

  it("is whole while only what it runs on is still arriving", async () => {
    const { files, ask, now, eventually } = await voiceOnThisComputer();
    files.stopHalfway(PROGRAM);
    await ask("POST", "/prepare", { model: "moonshine" });
    await eventually(async () => expect((await now()).hearing).toMatchObject({ bytesLeft: 0, state: { phase: "downloading", received: SIZE }, runsOn: [{ bytes: SIZE, bytesLeft: HALF }] }));
  });

  it("carries on from what an earlier try left, asking only for the rest", async () => {
    const { files, now, arrivedEarlier, download } = await voiceOnThisComputer();
    arrivedEarlier(PROGRAM);
    arrivedEarlier(HEARING, HALF);
    expect(await now()).toMatchObject({ hearing: { bytesLeft: HALF, state: { phase: "unfinished", received: HALF }, runsOn: [{ bytesLeft: 0 }] }, voice: { phase: "unfinished", received: SIZE + HALF, total: 3 * SIZE } });
    expect((await download("moonshine")).models[0]).toMatchObject({ bytesLeft: 0, state: { phase: "ready" } });
    expect(files.asked).toEqual([{ name: HEARING, from: HALF }]);
  });

  it("goes on from where a download broke off: the next try asks the address only for the rest, and the file is whole", async () => {
    const { files, now, arrivedEarlier, download, contentsHere, eventually } = await voiceOnThisComputer();
    arrivedEarlier(PROGRAM);
    files.breakOffHalfway(HEARING);
    const broken = download("moonshine");
    await eventually(async () => expect((await now()).hearing).toMatchObject({ state: { phase: "downloading", received: HALF } }));
    files.breakOffNow(HEARING);
    expect((await broken).status).toBe(502);
    expect((await now()).hearing).toMatchObject({ bytesLeft: HALF, state: { phase: "failed", received: HALF } });
    files.asked.length = 0;
    files.sendWhole(HEARING);
    expect((await download("moonshine")).models[0]).toMatchObject({ bytesLeft: 0, state: { phase: "ready" } });
    expect(files.asked).toEqual([{ name: HEARING, from: HALF }]);
    expect(contentsHere(HEARING).equals(contentsOf(HEARING))).toBe(true);
  }, 30_000);

  it("says its download failed, on its own row only, and arrives when tried again", async () => {
    const { files, now, download } = await voiceOnThisComputer();
    files.sendsBrokenFiles();
    expect((await download("moonshine")).status).toBe(502);
    expect(await now()).toMatchObject({ hearing: { state: { phase: "failed", offline: false } }, speaking: { state: { phase: "missing" } }, voice: { phase: "failed" } });
    files.sendsGoodFiles();
    expect((await download("moonshine")).models[0]).toMatchObject({ state: { phase: "ready" } });
  });

  it("is removed without changing what calls and dictation use, and leaves the other model working", async () => {
    const { ask, now, calls, filesHere, download } = await voiceOnThisComputer();
    await download("moonshine");
    await download("kokoro");
    expect((await ask("DELETE", "?model=kokoro")).status).toBe(200);
    expect(calls).toEqual(["stop"]);
    expect(await now()).toMatchObject({ hearing: { state: { phase: "ready" } }, speaking: { bytesLeft: SIZE, state: { phase: "missing" } }, voice: { phase: "unfinished", hear: true, speak: false } });
    expect(filesHere()).toEqual(["kept/moonshine", HEARING, PROGRAM]);
  });

  it("answers that no model has that name, and deletes and stops nothing", async () => {
    const { files, ask, now, calls, filesHere, download, eventually } = await voiceOnThisComputer();
    await download("moonshine");
    files.stopHalfway(SPEAKING);
    await ask("POST", "/prepare", { model: "kokoro" });
    await eventually(async () => expect((await now()).speaking).toMatchObject({ state: { phase: "downloading", received: HALF } }));
    const here = filesHere();
    for (const name of ["program", "no-such-model", ""]) {
      expect((await ask("DELETE", `?model=${name}`)).status).toBe(404);
      expect((await ask("POST", "/cancel", { model: name })).status).toBe(404);
      expect((await ask("POST", "/prepare", { model: name })).status).toBe(404);
    }
    expect(filesHere()).toEqual(here);
    expect((await now()).speaking).toMatchObject({ state: { phase: "downloading", received: HALF } });
    expect(calls).toEqual([]);
  });
});

describe("the whole voice on this computer", () => {
  it("downloads both models through the same download a single model uses, each file once, and loads them", async () => {
    const { files, ask, now, calls, eventually } = await voiceOnThisComputer();
    files.stopHalfway(SPEAKING);
    expect((await ask("GET")).model).toMatchObject({ phase: "missing" });
    expect((await ask("POST", "/prepare")).model).toMatchObject({ phase: "downloading" });
    await ask("POST", "/prepare", { model: "kokoro" });
    await eventually(async () => expect(await now()).toMatchObject({
      hearing: { state: { phase: "ready" } }, speaking: { bytesLeft: HALF, state: { phase: "downloading", received: HALF } },
      voice: { phase: "downloading", received: 2 * SIZE + HALF, total: 3 * SIZE, hear: true, speak: false },
    }));
    expect((await ask("DELETE")).status).toBe(409);
    files.sendRest(SPEAKING);
    await eventually(async () => expect((await now()).voice).toMatchObject({ phase: "ready" }));
    await eventually(async () => expect(calls).toEqual(["warm"]));
    expect(files.asked.map(({ name }) => name).sort()).toEqual([SPEAKING, HEARING, PROGRAM]);
  });

  it("is TinyASR and Phonon where they run: it downloads the size it says, and is ready without Moonshine and Kokoro", async () => {
    const { files, ask, now, calls } = await voiceOnThisComputer({ runsTinyAsrAndPhonon: true });
    expect(await ask("GET")).toMatchObject({ size: 4 * SIZE, model: { phase: "missing" } });
    expect((await ask("POST", "/prepare", { wait: true })).model).toEqual({ phase: "ready", hear: false, speak: false });
    expect(files.asked.map(({ name }) => name).sort()).toEqual([PHONONS, "phonon/program.bin", ENGLISH, "tinyasr/program.bin"]);
    expect(await now()).toMatchObject({ hearing: { state: { phase: "missing" } }, speaking: { state: { phase: "missing" } } });
    expect(calls).toEqual([]);
  });

  it("stops for the row and the page alike: Cancel on the one model still arriving ends the whole download and keeps the model that is whole", async () => {
    const { files, ask, now, filesHere, eventually } = await voiceOnThisComputer();
    files.stopHalfway(SPEAKING);
    await ask("POST", "/prepare");
    await eventually(async () => expect(await now()).toMatchObject({ hearing: { state: { phase: "ready" } }, speaking: { state: { phase: "downloading", received: HALF } } }));
    expect(await ask("POST", "/cancel", { model: "kokoro" })).toMatchObject({ status: 200, model: { phase: "unfinished", hear: true, speak: false } });
    expect(await now()).toMatchObject({ hearing: { state: { phase: "ready" } }, speaking: { bytesLeft: SIZE, state: { phase: "missing" } } });
    expect(filesHere()).toEqual(["kept/moonshine", HEARING, PROGRAM]);
  });

  it("stops every model still arriving when cancelled as a whole, and leaves nothing of them", async () => {
    const { files, ask, now, calls, filesHere, eventually } = await voiceOnThisComputer();
    files.stopHalfway(HEARING);
    files.stopHalfway(SPEAKING);
    await ask("POST", "/prepare", { model: "moonshine" });
    await ask("POST", "/prepare", { model: "kokoro" });
    await eventually(async () => expect((await now()).voice).toMatchObject({ phase: "downloading", received: 2 * HALF }));
    expect(await ask("POST", "/cancel")).toMatchObject({ status: 200, model: { phase: "missing" } });
    expect(filesHere()).toEqual([]);
    expect(calls).not.toContain("warm");
  });

  it("is removed with everything it downloaded, the program alone included, and changes no choice for calls or dictation", async () => {
    const { ask, calls, filesHere, download, arrivedEarlier } = await voiceOnThisComputer();
    await download("moonshine");
    await download("kokoro");
    expect(await ask("DELETE")).toMatchObject({ status: 200, model: { phase: "missing" } });
    expect(filesHere()).toEqual([]);
    expect(calls).toEqual(["stop"]);
    arrivedEarlier(PROGRAM);
    expect((await ask("GET")).program).toEqual({ bytes: SIZE });
    expect((await ask("DELETE")).status).toBe(200);
    expect((await ask("GET")).program).toEqual({ bytes: 0 });
    expect(filesHere()).toEqual([]);
  });

  it("hears a turn as soon as its hearing files are here, downloading nothing for it", async () => {
    const { base, files, arrivedEarlier } = await voiceOnThisComputer();
    arrivedEarlier(PROGRAM);
    arrivedEarlier(HEARING);
    const res = await fetch(`${base}/transcribe`, { method: "POST", headers: { "content-type": "audio/wav" }, body: encodeWav(new Float32Array(16_000).fill(0.1), 16_000) });
    expect(await res.json()).toEqual({ text: "hello there" });
    expect(files.asked).toEqual([]);
  });
});
