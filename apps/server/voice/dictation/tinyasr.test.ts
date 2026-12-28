import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { VOICE_LANGUAGE_CODES } from "../../../../packages/shared/voice-chat.ts";
import type { ModelFile } from "../../local-voice/models.ts";
import { LocalShelf, TINYASR } from "../../local-voice/shelf.ts";
import { LANGUAGE_DETECTOR, SPEECH_DETECTOR } from "../../local-voice/tinyasr-files.ts";
import { SPOKEN } from "../stand-in/spoken.ts";
import type { DictationEvent, DictationLine } from "./contract.ts";
import { createTinyAsrDictation } from "./tinyasr.ts";

const STAND_IN = fileURLToPath(new URL("../stand-in/hearing-program.ts", import.meta.url));
const ENGLISH = "tinyasr-en-es-it-pt", VIETNAMESE = "tinyasr-vi", FRENCH = "tinyasr-fr-de";

const cleanUps: Array<() => unknown> = [];
afterEach(async () => { for (const cleanUp of cleanUps.splice(0).toReversed()) await cleanUp(); });

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "tako-hearing-"));
  cleanUps.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

function hearing(downloaded: readonly string[], { sure = 0.9, ended, judgesOnlyAtTheEnd = false, hasProgram = true }: { sure?: number; ended?: number; judgesOnlyAtTheEnd?: boolean; hasProgram?: boolean } = {}) {
  const dir = scratch(), pids = scratch();
  const models = TINYASR.map((model) => ({ ...model, needs: hasProgram ? [SPEECH_DETECTOR, LANGUAGE_DETECTOR] : [[]] }));
  mkdirSync(path.join(dir, "tinyasr"));
  const filesOf = (id: string) => models.filter((model) => model.id === id).flatMap(({ files }) => files);
  const put = (files: readonly ModelFile[]) => {
    for (const { unzipsTo } of files) {
      writeFileSync(path.join(dir, unzipsTo!.path), "");
      truncateSync(path.join(dir, unzipsTo!.path), unzipsTo!.bytes);
    }
  };
  put([...SPEECH_DETECTOR, ...LANGUAGE_DETECTOR, ...downloaded.flatMap(filesOf)]);
  const before = [STAND_IN, "--pids", pids, "--sure", String(sure), ...(ended === undefined ? [] : ["--ended", String(ended)]), ...(judgesOnlyAtTheEnd ? ["--judges-only-at-the-end"] : [])];
  let program = { command: process.execPath, before };
  const open = () => createTinyAsrDictation({ shelf: new LocalShelf({ dir, models }), program });
  let service = open();
  const started = () => readdirSync(pids).map((pid) => ({ pid: Number(pid), language: readFileSync(path.join(pids, pid), "utf8") }));
  const running = () => started().filter(({ pid }) => isAlive(pid)).length;
  const lines: DictationLine[] = [];
  cleanUps.push(async () => {
    for (const line of lines) line.cancel();
    await expect.poll(running, { timeout: 8_000 }).toBe(0);
  });
  return {
    dir, before, started, running,
    restart: () => { service = open(); },
    download: (id: string) => put(filesOf(id)),
    remove: (id: string) => { for (const { unzipsTo } of filesOf(id)) rmSync(path.join(dir, unzipsTo!.path)); },
    startsFrom: (command: string) => {
      program = { command, before: [] };
      service = open();
    },
    async take({ language = "auto", likely = [] }: { language?: string; likely?: string[] } = {}, signal = new AbortController().signal) {
      const events: DictationEvent[] = [];
      const line = await service.open({ key: "", language, likelyLanguages: likely, vocabulary: [], personWroteWords: false }, (event) => events.push(event), signal);
      lines.push(line);
      const sound = (level: number, seconds: number) => {
        for (let sent = 0; sent < seconds * 10; sent += 1) line.sound(new Uint8Array(new Int16Array(1_600).fill(level).buffer));
      };
      return {
        line, events,
        speaks: (what: keyof typeof SPOKEN, seconds: number) => sound(SPOKEN[what], seconds), isQuiet: (seconds: number) => sound(0, seconds),
        last: () => expect.poll(() => events.at(-1), { timeout: 8_000, interval: 10 }),
      };
    },
  };
}

describe("TinyASR", () => {
  it("shows words that may still change, settles them at a pause, and brings the last ones after stop", async () => {
    const { take, running } = hearing([ENGLISH]);
    const { line, speaks, isQuiet, last, events } = await take({ language: "en" });
    speaks("en", 0.6);
    await last().toEqual({ type: "words", settled: "", loose: "Call me" });
    isQuiet(0.8);
    await last().toEqual({ type: "words", settled: "Call me", loose: "" });
    speaks("en", 0.3);
    await last().toEqual({ type: "words", settled: "Call me", loose: "at" });
    line.finish();
    await last().toEqual({ type: "done", text: "Call me at" });
    await expect.poll(running).toBe(0);
    expect(events.filter(({ type }) => type === "done")).toHaveLength(1);
  });

  it("says at a pause how likely the sentence is over", async () => {
    const { take } = hearing([ENGLISH], { ended: 0.87 });
    const { speaks, isQuiet, last } = await take({ language: "en" });
    speaks("en", 0.6);
    isQuiet(0.8);
    await last().toEqual({ type: "sentence-ended", probability: 0.87 });
  });

  it("reads the take again from its start once it is sure of another language, and starts the next one in it, also after a restart", async () => {
    const { take, started, running, restart } = hearing([ENGLISH, VIETNAMESE]);
    const first = await take({ likely: ["en", "vi"] });
    first.speaks("vi", 0.9);
    await first.last().toEqual({ type: "words", settled: "", loose: "zzz zzz zzz" });
    first.speaks("vi", 0.6);
    await first.last().toEqual({ type: "words", settled: "", loose: "Gọi cho tôi lúc chín" });
    first.line.finish();
    await first.last().toEqual({ type: "done", text: "Gọi cho tôi lúc chín" });
    expect(started().map(({ language }) => language).toSorted()).toEqual(["en", "vi"]);
    restart();
    const next = await take({ likely: ["en", "vi"] });
    next.speaks("vi", 0.3);
    await next.last().toEqual({ type: "words", settled: "", loose: "Gọi" });
    next.line.cancel();
    await expect.poll(running).toBe(0);
  });

  it("reads the whole take again when it is only sure after stop", async () => {
    const { take } = hearing([ENGLISH, VIETNAMESE]);
    const { line, speaks, last } = await take({ likely: ["en", "vi"] });
    speaks("vi", 1.2);
    line.finish();
    await last().toEqual({ type: "done", text: "Gọi cho tôi lúc" });
  });

  it.each([["too short to tell", 0.6, 0.99], ["not clear enough", 1.5, 0.6]])("stays with the likeliest language it has when the speech is %s", async (_why, seconds, sure) => {
    const { take, started } = hearing([ENGLISH, VIETNAMESE], { sure });
    const { line, speaks, last } = await take({ likely: ["fr", "vi", "en"] });
    speaks("en", seconds);
    line.finish();
    await last().toMatchObject({ type: "done" });
    expect(started().map(({ language }) => language)).toEqual(["vi"]);
  });

  it("reads the whole take again in the right language when that only shows in the last judgement", async () => {
    const { take, started } = hearing([ENGLISH, VIETNAMESE], { judgesOnlyAtTheEnd: true });
    const { line, speaks, last, events } = await take({ likely: ["en", "vi"] });
    speaks("vi", 2.4);
    await last().toEqual({ type: "words", settled: "", loose: "zzz zzz zzz zzz zzz zzz zzz zzz" });
    line.finish();
    await last().toEqual({ type: "done", text: "Gọi cho tôi lúc chín giờ sáng nhé." });
    expect(events.filter(({ type }) => type === "done")).toHaveLength(1);
    expect(started().map(({ language }) => language).toSorted()).toEqual(["en", "vi"]);
  });

  it("stays in its language when a minute went by before it could tell another one", async () => {
    const { take, started } = hearing([ENGLISH, VIETNAMESE], { judgesOnlyAtTheEnd: true });
    const { line, speaks, isQuiet, last } = await take({ likely: ["en", "vi"] });
    speaks("vi", 1.2);
    isQuiet(60);
    line.finish();
    await last().toEqual({ type: "done", text: "zzz zzz zzz zzz" });
    expect(started().map(({ language }) => language)).toEqual(["en"]);
  });

  it("leaves no program and brings no more words when it is cancelled while it reads the take again", async () => {
    const { take, started, running } = hearing([ENGLISH, VIETNAMESE], { judgesOnlyAtTheEnd: true });
    const { line, speaks, last, events } = await take({ likely: ["en", "vi"] });
    speaks("vi", 30);
    line.finish();
    await expect.poll(() => started().length, { interval: 1 }).toBe(2);
    line.cancel();
    const before = events.length;
    await expect.poll(running).toBe(0);
    expect(events).toHaveLength(before);
    await last().toMatchObject({ type: "words" });
  });

  it("does not repeat what it said about earlier pauses when it reads the take again", async () => {
    const { take } = hearing([ENGLISH, VIETNAMESE], { ended: 0.9 });
    const { speaks, isQuiet, last, events } = await take({ likely: ["en", "vi"] });
    const pauses = () => events.filter(({ type }) => type === "sentence-ended").length;
    speaks("vi", 0.6);
    isQuiet(1);
    await expect.poll(pauses).toBe(1);
    speaks("vi", 0.6);
    await last().toEqual({ type: "words", settled: "Gọi cho", loose: "tôi lúc" });
    expect(pauses()).toBe(1);
    isQuiet(1);
    await expect.poll(pauses).toBe(2);
  });

  it.each([["picked by hand", "vi"], ["the only one here", "auto"]])("starts the next take in the language of the last one when that was %s", async (_why, language) => {
    const { take, download } = hearing([VIETNAMESE]);
    const first = await take({ language });
    first.speaks("vi", 0.6);
    first.line.finish();
    await first.last().toMatchObject({ type: "done" });
    download(ENGLISH);
    const next = await take({ likely: ["en", "vi"] });
    next.speaks("vi", 0.3);
    await next.last().toEqual({ type: "words", settled: "", loose: "Gọi" });
  });

  it("forgets the language of a cancelled take, and of a file that is gone", async () => {
    const { take, remove } = hearing([ENGLISH, VIETNAMESE]);
    const hears = async (what: "en" | "vi", seconds: number, likely: string[]) => {
      const { line, speaks, last } = await take({ likely });
      speaks(what, seconds);
      line.finish();
      return last();
    };
    const dropped = await take({ likely: ["en", "vi"] });
    dropped.speaks("vi", 1.2);
    await dropped.last().toEqual({ type: "words", settled: "", loose: "Gọi cho tôi lúc" });
    dropped.line.cancel();
    await (await hears("en", 0.3, ["en", "vi"])).toEqual({ type: "done", text: "Call" });
    await (await hears("vi", 1.2, ["en", "vi"])).toEqual({ type: "done", text: "Gọi cho tôi lúc" });
    remove(VIETNAMESE);
    await (await hears("vi", 1.2, ["en"])).toEqual({ type: "done", text: "zzz zzz zzz zzz" });
  });

  it.skipIf(process.platform === "win32")("loses only the take whose program can't be started again", async () => {
    const { take, before, dir, startsFrom } = hearing([ENGLISH, VIETNAMESE]);
    const program = path.join(dir, "hear");
    writeFileSync(program, `#!/bin/sh\nexec ${[process.execPath, ...before].map((one) => `'${one}'`).join(" ")} "$@"\n`, { mode: 0o755 });
    startsFrom(program);
    const [changing, other] = [await take({ likely: ["en", "vi"] }), await take({ language: "en" })];
    rmSync(program);
    changing.speaks("vi", 1.2);
    await changing.last().toEqual({ type: "failed", why: "service" });
    other.speaks("en", 0.3);
    other.line.finish();
    await other.last().toEqual({ type: "done", text: "Call" });
  });

  it("says when it can't run on this computer at all, rather than that a language is missing", async () => {
    const { take } = hearing([VIETNAMESE], { hasProgram: false });
    for (const language of ["auto", "vi"]) await (await take({ language })).last().toEqual({ type: "failed", why: "nothing-set-up", cannotRunHere: true });
  });

  it("changes language once at most, however the judgement swings", async () => {
    const { take, started } = hearing([ENGLISH, VIETNAMESE]);
    const { line, speaks, last } = await take({ likely: ["en", "vi"] });
    speaks("vi", 1);
    speaks("en", 4.5);
    line.finish();
    await last().toMatchObject({ type: "done" });
    expect(started().map(({ language }) => language).toSorted()).toEqual(["en", "vi"]);
  });

  it("names the language it can't hear when its file is not here", async () => {
    const { take, running } = hearing([ENGLISH]);
    const { speaks, last } = await take({ likely: ["en", "vi"] });
    speaks("vi", 1.2);
    await last().toEqual({ type: "failed", why: "nothing-set-up", missingLanguage: "vi" });
    await expect.poll(running).toBe(0);
    for (const language of ["vi", "ca"]) await (await take({ language })).last().toEqual({ type: "failed", why: "nothing-set-up", missingLanguage: language });
  });

  it("loses only the take whose program crashed", async () => {
    const { take, running } = hearing([ENGLISH]);
    const [crashing, other] = [await take({ language: "en" }), await take({ language: "en" })];
    crashing.speaks("crash", 0.1);
    await crashing.last().toEqual({ type: "failed", why: "service" });
    other.speaks("en", 0.3);
    other.line.finish();
    await other.last().toEqual({ type: "done", text: "Call" });
    await expect.poll(running).toBe(0);
  });

  it("leaves no program behind when the take is cancelled or given up while it starts", async () => {
    const { take, running, started } = hearing([ENGLISH]);
    const { line, speaks, events } = await take({ language: "en" });
    line.cancel();
    speaks("en", 1);
    const stop = new AbortController();
    const opening = take({ language: "en" }, stop.signal);
    stop.abort();
    await expect(opening).rejects.toThrow();
    await expect.poll(running).toBe(0);
    expect(started().length).toBeGreaterThan(0);
    expect(events).toEqual([]);
  });

  it("ends its program when the app is killed", async () => {
    const { dir, before, running } = hearing([ENGLISH]);
    const app = spawn(process.execPath, ["--input-type=module", "-e", `
      import path from "node:path";
      import { createTinyAsrDictation } from ${JSON.stringify(new URL("tinyasr.ts", import.meta.url).href)};
      const shelf = { isReady: () => true, runsHere: () => true, file: (relative) => path.join(${JSON.stringify(dir)}, relative), write: () => {} };
      const service = createTinyAsrDictation({ shelf, program: { command: process.execPath, before: ${JSON.stringify(before)} } });
      await service.open({ key: "", language: "en", vocabulary: [], personWroteWords: false }, () => {}, new AbortController().signal);
      setInterval(() => {}, 1000);
    `]);
    cleanUps.push(() => app.kill("SIGKILL"));
    await expect.poll(running, { timeout: 8_000 }).toBe(1);
    app.kill("SIGKILL");
    await once(app, "exit");
    await expect.poll(running, { timeout: 8_000 }).toBe(0);
  });

  it("has a file for every language Tako offers but Catalan", async () => {
    const { take } = hearing(TINYASR.map(({ id }) => id));
    const missing: string[] = [];
    for (const language of VOICE_LANGUAGE_CODES) {
      const { line, events } = await take({ language });
      line.finish();
      await expect.poll(() => events.at(-1)?.type).toMatch(/done|failed/);
      if (events.at(-1)!.type === "failed") missing.push(language);
    }
    expect(missing).toEqual(["ca"]);
  }, 40_000);

  it("hears French with the file that also holds German", async () => {
    const { take, started } = hearing([FRENCH]);
    const { line, speaks, last } = await take({ language: "fr" });
    speaks("fr", 0.6);
    line.finish();
    await last().toEqual({ type: "done", text: "Appelle moi" });
    expect(started().map(({ language }) => language)).toEqual(["fr"]);
  });
});
