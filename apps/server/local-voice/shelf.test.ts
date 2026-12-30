import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ModelStore, placesOf, type ModelFile } from "./models.ts";
import { LOCAL_MODELS, LocalShelf, type LocalModel } from "./shelf.ts";

const cleanUps: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanUp of cleanUps.splice(0).toReversed()) await cleanUp();
});

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-voice-shelf-"));
  cleanUps.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const SIZE = 40_000;
const HALF = SIZE / 2;
const contentsOf = (name: string) => Buffer.alloc(SIZE, `${name} `);

async function fileServer() {
  const requests: Array<{ name: string; from: number }> = [];
  const broken = new Set<string>();
  const halfOnly = new Set<string>();
  const waiting = new Map<string, () => void>();
  const server = createServer((req, res: ServerResponse) => {
    const name = req.url!.slice(1);
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
    requests.push({ name, from });
    const contents = broken.has(name) ? Buffer.alloc(SIZE, "?") : contentsOf(name);
    res.writeHead(from ? 206 : 200, { "content-length": SIZE - from });
    if (!halfOnly.has(name)) return res.end(contents.subarray(from));
    res.write(contents.subarray(from, HALF));
    waiting.set(name, () => res.end(contents.subarray(Math.max(from, HALF))));
  });
  const listen = async (port: number) => {
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    return (server.address() as AddressInfo).port;
  };
  const unplug = async () => {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  };
  const port = await listen(0);
  cleanUps.push(unplug);
  const file = (name: string): ModelFile => ({ path: name, url: `http://127.0.0.1:${port}/${name}`, bytes: SIZE, sha256: createHash("sha256").update(contentsOf(name)).digest("hex") });
  return {
    file, broken, unplug,
    replug: () => listen(port),
    timesAsked: (name: string) => requests.filter((request) => request.name === name).length,
    lastAsked: (name: string) => requests.findLast((request) => request.name === name),
    stopHalfway: (name: string) => halfOnly.add(name),
    sendRest: (name: string) => {
      halfOnly.delete(name);
      waiting.get(name)?.();
    },
  };
}

type Server = Awaited<ReturnType<typeof fileServer>>;

function hearingAndSpeaking({ file }: Server): LocalModel[] {
  const runtime = [file("runtime/library.bin")];
  return [
    { id: "hearing", pickedAs: "hearing", name: "Hearing", part: "hear", languages: ["en"], line: "englishOnly", files: [file("hearing/model.bin")], needs: [runtime] },
    { id: "speaking", pickedAs: "speaking", name: "Speaking", part: "speak", languages: ["en"], line: "englishOnly", files: [file("speaking/model.bin")], needs: [runtime] },
  ];
}

const stateOf = (shelf: LocalShelf, id: string) => shelf.list().find((model) => model.id === id)!.state;
const received = (shelf: LocalShelf, id: string, bytes: number) => vi.waitFor(() => expect(stateOf(shelf, id)).toMatchObject({ received: bytes }), { timeout: 10_000 });
const filesIn = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")).toSorted();

describe("LocalShelf", () => {
  it("downloads one model and leaves the other alone", async () => {
    const server = await fileServer();
    const dir = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    expect(shelf.list()).toMatchObject([
      { id: "hearing", part: "hear", languages: ["en"], bytes: 2 * SIZE, bytesLeft: 2 * SIZE, runsHere: true, state: { phase: "missing" } },
      { id: "speaking", part: "speak", bytes: 2 * SIZE, bytesLeft: 2 * SIZE, state: { phase: "missing" } },
    ]);
    await shelf.download("hearing");
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "missing" });
    expect(filesIn(dir)).toEqual(["hearing/model.bin", "kept/hearing", "runtime/library.bin"]);
  });

  it("deletes what arrived on Cancel, and a model picked again at once still arrives", async () => {
    const server = await fileServer();
    const dir = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    server.stopHalfway("hearing/model.bin");
    const cancelled = expect(shelf.download("hearing")).rejects.toThrow("cancelled");
    await received(shelf, "hearing", HALF);
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "downloading", received: HALF });
    await shelf.cancel("hearing");
    await cancelled;
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "missing" });
    expect(filesIn(dir)).toEqual([]);

    const cancelledAgain = expect(shelf.download("hearing")).rejects.toThrow("cancelled");
    await received(shelf, "hearing", HALF);
    const cancelling = shelf.cancel("hearing");
    server.sendRest("hearing/model.bin");
    await Promise.all([cancelling, cancelledAgain, shelf.download("hearing")]);
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
    await shelf.cancel("hearing");
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
  });

  it("tells that what is here changed once a download ended and once a model was removed, not when a download failed", async () => {
    const server = await fileServer(), [hearing, speaking] = hearingAndSpeaking(server);
    const readyWhenTold: string[][] = [];
    const shelf: LocalShelf = new LocalShelf({ dir: scratch(), models: [hearing!, speaking!], changed: () => readyWhenTold.push([hearing!, speaking!].filter(({ id }) => shelf.isReady(id)).map(({ id }) => id)) });
    server.broken.add(speaking!.files[0]!.path);
    await expect(shelf.download(speaking!.id)).rejects.toThrow();
    await shelf.download(hearing!.id);
    await shelf.remove(hearing!.id);
    expect(readyWhenTold).toEqual([[hearing!.id], []]);
  }, 20_000);

  it("carries on where it stopped after the app was closed half-way", async () => {
    const server = await fileServer();
    const dir = scratch();
    const models = hearingAndSpeaking(server);
    server.stopHalfway("hearing/model.bin");
    const app = spawn(process.execPath, ["--input-type=module", "-e", `
      const { LocalShelf } = await import(${JSON.stringify(new URL("./shelf.ts", import.meta.url).href)});
      await new LocalShelf(${JSON.stringify({ dir, models })}).download("hearing");
    `], { stdio: ["ignore", "ignore", "inherit"] });
    const closed = once(app, "exit");
    cleanUps.push(() => void app.kill("SIGKILL"));
    const shelf = new LocalShelf({ dir, models });
    await received(shelf, "hearing", HALF);
    app.kill("SIGKILL");
    await closed;
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "unfinished", received: HALF });
    server.sendRest("hearing/model.bin");
    await shelf.download("hearing");
    expect(server.lastAsked("hearing/model.bin")).toEqual({ name: "hearing/model.bin", from: HALF });
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
  }, 20_000);

  it("fails on a broken file, and can be tried again", async () => {
    const server = await fileServer();
    const shelf = new LocalShelf({ dir: scratch(), models: hearingAndSpeaking(server) });
    server.broken.add("hearing/model.bin");
    await expect(shelf.download("hearing")).rejects.toThrow(/did not match/);
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "failed", received: 0, offline: false });
    server.broken.clear();
    await shelf.download("hearing");
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
  }, 20_000);

  it("says offline when the connection is lost, keeps what arrived and carries on from it", async () => {
    const server = await fileServer();
    const shelf = new LocalShelf({ dir: scratch(), models: hearingAndSpeaking(server) });
    server.stopHalfway("hearing/model.bin");
    const lost = expect(shelf.download("hearing")).rejects.toThrow(/no connection/);
    await received(shelf, "hearing", HALF);
    await server.unplug();
    await lost;
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "failed", received: HALF, offline: true });
    server.sendRest("hearing/model.bin");
    await server.replug();
    await shelf.download("hearing");
    expect(server.lastAsked("hearing/model.bin")).toMatchObject({ from: HALF });
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
  }, 20_000);

  it("removes one language and keeps the other, with what both need until the last one goes", async () => {
    const server = await fileServer();
    const dir = scratch();
    const program = [server.file("hearing/program")];
    const silence = [server.file("hearing/silence.bin")];
    const language = (id: string, languages: readonly string[]): LocalModel => ({ id, pickedAs: "hearing", name: id, part: "hear", languages, line: "englishOnly", files: [server.file(`hearing/${id}.bin`)], needs: [program, silence] });
    const shelf = new LocalShelf({ dir, models: [language("western", ["en", "es", "it", "pt"]), language("vietnamese", ["vi"])] });
    await shelf.download("western");
    await shelf.download("vietnamese");
    await shelf.remove("western");
    expect(shelf.list().map(({ state }) => state)).toEqual([{ phase: "missing" }, { phase: "ready" }]);
    expect(filesIn(dir)).toEqual(["hearing/program", "hearing/silence.bin", "hearing/vietnamese.bin", "kept/vietnamese"]);
    await shelf.remove("vietnamese");
    expect(filesIn(dir)).toEqual([]);
  });

  it("fetches what two models share once, and cancelling one does not take it from the other", async () => {
    const server = await fileServer();
    const dir = scratch();
    const models = hearingAndSpeaking(server);
    const shelf = new LocalShelf({ dir, models });
    server.stopHalfway("runtime/library.bin");
    const cancelled = expect(shelf.download("hearing")).rejects.toThrow("cancelled");
    const speaking = shelf.download("speaking");
    await received(shelf, "hearing", SIZE + HALF);
    await received(shelf, "speaking", SIZE + HALF);
    const unfinished = { phase: "unfinished", received: SIZE + HALF };
    expect(new LocalShelf({ dir, models }).list().map(({ state }) => state)).toEqual([unfinished, unfinished]);
    await shelf.cancel("hearing");
    await cancelled;
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "missing" });
    server.sendRest("runtime/library.bin");
    await speaking;
    expect(server.timesAsked("runtime/library.bin")).toBe(1);
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "ready" });
    expect(filesIn(dir)).toEqual(["kept/speaking", "runtime/library.bin", "speaking/model.bin"]);
  });

  it("stops fetching what is shared when the only model downloading is cancelled, and keeps it for one cut short earlier", async () => {
    const server = await fileServer();
    const dir = scratch();
    mkdirSync(path.join(dir, "speaking"));
    writeFileSync(path.join(dir, "speaking/model.bin.part"), contentsOf("speaking/model.bin").subarray(0, 100));
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    server.stopHalfway("runtime/library.bin");
    const cancelled = expect(shelf.download("hearing")).rejects.toThrow("cancelled");
    await received(shelf, "hearing", SIZE + HALF);
    await shelf.cancel("hearing");
    await cancelled;
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "unfinished", received: 100 + HALF });
    server.sendRest("runtime/library.bin");
    await shelf.download("speaking");
    expect(server.lastAsked("runtime/library.bin")).toMatchObject({ from: HALF });
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "ready" });
  });

  it("holds only what the list says after models are swapped", async () => {
    const server = await fileServer();
    const dir = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    await shelf.download("hearing");
    server.stopHalfway("speaking/model.bin");
    const cancelled = expect(shelf.download("speaking")).rejects.toThrow("cancelled");
    await received(shelf, "speaking", SIZE + HALF);
    await expect(shelf.remove("speaking")).rejects.toThrow(/still downloading/);
    await shelf.cancel("speaking");
    await cancelled;
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
    await shelf.remove("hearing");
    expect(filesIn(dir)).toEqual([]);
    await shelf.download("hearing");
    expect(shelf.list().map(({ state }) => state)).toEqual([{ phase: "ready" }, { phase: "missing" }]);
    expect(filesIn(dir)).toEqual(["hearing/model.bin", "kept/hearing", "runtime/library.bin"]);
  });

  it("does not download a model that needs a program this computer has no build of", async () => {
    const server = await fileServer();
    const [hearing] = hearingAndSpeaking(server);
    const shelf = new LocalShelf({ dir: scratch(), models: [{ ...hearing!, needs: [[]] }] });
    expect(shelf.list()).toMatchObject([{ runsHere: false, state: { phase: "missing" } }]);
    await expect(shelf.download("hearing")).rejects.toThrow(/can't run on this computer/);
  });

  it("leaves files it does not know, inside its folder or behind a link out of it", async () => {
    const server = await fileServer();
    const dir = scratch();
    const elsewhere = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    await shelf.download("hearing");
    writeFileSync(path.join(dir, "hearing/notes.txt"), "mine");
    writeFileSync(path.join(elsewhere, "notes.txt"), "mine");
    symlinkSync(elsewhere, path.join(dir, "speaking"), "junction");
    await shelf.remove("hearing");
    await shelf.remove("speaking");
    expect(filesIn(dir)).toEqual(["hearing/notes.txt", "speaking/notes.txt"]);
    expect(filesIn(elsewhere)).toEqual(["notes.txt"]);
  });

  it("refuses to write or delete a model through a link out of its folder", async () => {
    const server = await fileServer();
    const dir = scratch();
    const elsewhere = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    symlinkSync(elsewhere, path.join(dir, "speaking"), "junction");
    await expect(shelf.download("speaking")).rejects.toThrow(/outside/);
    expect(filesIn(elsewhere)).toEqual([]);
    writeFileSync(path.join(elsewhere, "model.bin"), "mine");
    await expect(shelf.remove("speaking")).rejects.toThrow(/outside/);
    expect(() => new ModelStore({ dir, files: [server.file("speaking/model.bin")] }).remove()).toThrow(/outside/);
    expect(readFileSync(path.join(elsewhere, "model.bin"), "utf8")).toBe("mine");
  });

  it.skipIf(process.platform === "win32")("refuses to write into a file elsewhere that an unfinished one links to", async () => {
    const server = await fileServer();
    const dir = scratch();
    const other = path.join(scratch(), "mine.txt");
    writeFileSync(other, "mine");
    mkdirSync(path.join(dir, "hearing"));
    symlinkSync(other, path.join(dir, "hearing/model.bin.part"));
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    await expect(shelf.download("hearing")).rejects.toThrow(/outside/);
    await shelf.cancel("hearing");
    expect(readFileSync(other, "utf8")).toBe("mine");
    await shelf.download("hearing");
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
  });

  it("works in a folder that is itself a link, such as one moved to another disk", async () => {
    const server = await fileServer();
    const disk = scratch();
    const dir = path.join(scratch(), "voice");
    symlinkSync(disk, dir, "junction");
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    await shelf.download("hearing");
    expect(filesIn(disk)).toContain("hearing/model.bin");
    await shelf.remove("hearing");
    expect(filesIn(disk)).toEqual([]);
  });

  it("says what is left to download, not what is already here", async () => {
    const server = await fileServer();
    const shelf = new LocalShelf({ dir: scratch(), models: hearingAndSpeaking(server) });
    const left = () => shelf.list().map(({ bytesLeft }) => bytesLeft);
    expect(shelf.bytesLeft(["hearing", "speaking"])).toBe(3 * SIZE);
    await shelf.download("hearing");
    expect(left()).toEqual([0, SIZE]);
    server.stopHalfway("speaking/model.bin");
    const lost = expect(shelf.download("speaking")).rejects.toThrow(/no connection/);
    await received(shelf, "speaking", SIZE + HALF);
    await server.unplug();
    await lost;
    expect(left()).toEqual([0, HALF]);
    expect(shelf.list()[1]).toMatchObject({ bytes: 2 * SIZE, state: { received: SIZE + HALF } });
    expect(shelf.bytesOnDisk(["hearing", "speaking"])).toBe(2 * SIZE + HALF);
  }, 20_000);

  it("clears what two models share when the second one fails with nothing, after the first was removed", async () => {
    const server = await fileServer();
    const dir = scratch();
    const shelf = new LocalShelf({ dir, models: hearingAndSpeaking(server) });
    await shelf.download("hearing");
    server.broken.add("speaking/model.bin");
    const failing = expect(shelf.download("speaking")).rejects.toThrow(/did not match/);
    await shelf.remove("hearing");
    expect(filesIn(dir)).toContain("runtime/library.bin");
    await failing;
    expect(filesIn(dir)).toEqual([]);
    expect(stateOf(shelf, "speaking")).toMatchObject({ phase: "failed", received: 0 });
  }, 20_000);

  it("is never ready where its program has no build, and can still be removed there", async () => {
    const server = await fileServer();
    const dir = scratch();
    const [hearing] = hearingAndSpeaking(server);
    await new LocalShelf({ dir, models: [hearing!] }).download("hearing");
    const shelf = new LocalShelf({ dir, models: [{ ...hearing!, needs: [[]] }] });
    expect(shelf.list()).toMatchObject([{ runsHere: false, state: { phase: "unfinished" } }]);
    await shelf.remove("hearing");
    expect(existsSync(path.join(dir, "hearing/model.bin"))).toBe(false);
  });

  it("gives every place on the disk to one file, downloaded, unpacked or unfinished", () => {
    const files = new Set(LOCAL_MODELS.flatMap(({ files: own, needs }) => [own, ...needs]).flat());
    const places = [...files].flatMap(placesOf);
    expect(places).toEqual([...new Set(places)]);
  });
});

describe("LocalShelf beside the voice that downloads as one", () => {
  async function sideBySide() {
    const server = await fileServer();
    const dir = scratch();
    const models = hearingAndSpeaking(server);
    const files = [server.file("runtime/library.bin"), server.file("hearing/model.bin"), server.file("speaking/model.bin")];
    return { server, dir, shelf: new LocalShelf({ dir, models }), bundle: new ModelStore({ dir, files }), reopenedBundle: () => new ModelStore({ dir, files }) };
  }

  it("keeps a model picked by itself when the whole voice is cancelled or removed, also after a restart", async () => {
    const { server, dir, shelf, bundle, reopenedBundle } = await sideBySide();
    await shelf.download("hearing");
    server.stopHalfway("speaking/model.bin");
    const cancelled = expect(bundle.ensure()).rejects.toThrow("cancelled");
    await vi.waitFor(() => expect(bundle.status()).toMatchObject({ phase: "downloading", received: 2 * SIZE + HALF }));
    await bundle.stopDownload();
    await cancelled;
    bundle.remove();
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
    reopenedBundle().remove();
    expect(stateOf(shelf, "hearing")).toEqual({ phase: "ready" });
    expect(filesIn(dir)).toEqual(["hearing/model.bin", "kept/hearing", "runtime/library.bin"]);
    await shelf.remove("hearing");
    expect(filesIn(dir)).toEqual([]);
  });

  it("fetches each file once when both download, and either can be cancelled without stopping the other", async () => {
    const { server, shelf, bundle } = await sideBySide();
    server.stopHalfway("speaking/model.bin");
    const cancelled = expect(bundle.ensure()).rejects.toThrow("cancelled");
    const speaking = shelf.download("speaking");
    await vi.waitFor(() => expect(bundle.status()).toMatchObject({ received: 2 * SIZE + HALF }));
    await expect(shelf.remove("hearing")).rejects.toThrow(/still downloading/);
    await bundle.stopDownload();
    await cancelled;
    bundle.remove();
    server.sendRest("speaking/model.bin");
    await speaking;
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "ready" });
    expect(server.timesAsked("speaking/model.bin")).toBe(1);

    server.stopHalfway("hearing/model.bin");
    const cancelledHearing = expect(shelf.download("hearing")).rejects.toThrow("cancelled");
    const whole = bundle.ensure();
    await received(shelf, "hearing", SIZE + HALF);
    await shelf.cancel("hearing");
    await cancelledHearing;
    server.sendRest("hearing/model.bin");
    await whole;
    expect(bundle.status()).toMatchObject({ phase: "ready" });
  });

  it("leaves the other half usable when one model of the whole voice is removed", async () => {
    const { shelf, bundle, dir } = await sideBySide();
    await bundle.ensure();
    expect(shelf.list().map(({ state }) => state.phase)).toEqual(["ready", "ready"]);
    await shelf.cancel("speaking");
    await shelf.remove("hearing");
    expect(stateOf(shelf, "speaking")).toEqual({ phase: "ready" });
    expect(filesIn(dir)).toEqual(["runtime/library.bin", "speaking/model.bin"]);
  });

  it("calls a model ready only once its program has started, and stops that start when the person cancels", async () => {
    const { file } = await fileServer();
    let started = () => {}, stops = 0;
    const program = {
      warm: () => new Promise<void>((resolve, reject) => { started = () => stops ? reject(new Error("stopped")) : resolve(); }),
      stop: async (whileStopped: () => Promise<void>) => { stops += 1; started(); await whileStopped(); },
    };
    const shelf = new LocalShelf({ dir: scratch(), models: [{ ...LOCAL_MODELS[0]!, id: "speaking", files: [file("voice")], needs: [] }], startedOnce: () => program });
    const phase = () => shelf.list()[0]!.state;
    const first = shelf.download("speaking");
    await expect.poll(phase).toEqual({ phase: "downloading", received: SIZE });
    started();
    await first;
    expect(phase()).toEqual({ phase: "ready" });

    await shelf.remove("speaking");
    const cancelled = expect(shelf.download("speaking")).rejects.toThrow("stopped");
    await expect.poll(phase).toEqual({ phase: "downloading", received: SIZE });
    await shelf.cancel("speaking");
    await cancelled;
    expect(phase()).toEqual({ phase: "missing" });
  });
});
