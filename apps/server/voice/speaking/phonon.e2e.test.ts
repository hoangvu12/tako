import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { SPEAKING_PROGRAM, SPEAKING_PROGRAM_FILES } from "../../local-voice/phonon-files.ts";
import { LocalShelf, PHONON } from "../../local-voice/shelf.ts";
import { encodeWav, speechLevelDb } from "../../local-voice/wav.ts";
import { programsAlive } from "../stand-in/programs-alive.ts";
import type { Spoken } from "./contract.ts";
import { createOnComputerSpeaking } from "./on-computer.ts";
import { createPhonon, type PhononFiles } from "./phonon.ts";

const build = process.env.TAKO_SPEAKING_BUILD;
const RATE = 24_000;
const LINE = "Sure, you have two meetings tomorrow, the first one at ten thirty.";
const sentence = (more: Partial<Spoken> = {}): Spoken => ({ key: "", model: "phonon", voice: "", speed: 1, language: "en", text: LINE, before: "", ...more });

describe.skipIf(!build)("Phonon's real program, in a folder with a Vietnamese name", { timeout: 120_000 }, () => {
  let dir: string, shelf: LocalShelf, files: PhononFiles;
  const phonons: Array<ReturnType<typeof createPhonon>> = [];

  beforeAll(async () => {
    const built = JSON.parse(readFileSync(path.join(build!, "built.json"), "utf8")) as { name: string; bytes: number; sha256: string; unzippedBytes: number };
    expect(SPEAKING_PROGRAM_FILES).toMatchObject([{ url: expect.stringMatching(new RegExp(`/${built.name}$`)), bytes: built.bytes, sha256: built.sha256, unzipsTo: { bytes: built.unzippedBytes } }]);
    const server = createServer((_request, response) => response.end(readFileSync(path.join(build!, built.name)))).listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const program = SPEAKING_PROGRAM_FILES.map((file) => ({ ...file, url: `http://127.0.0.1:${port}/${built.name}` }));
    dir = mkdtempSync(path.join(tmpdir(), "tako-Nguyễn Thị Ánh-"));
    shelf = new LocalShelf({ dir, models: [{ ...PHONON, needs: [program] }] });
    await shelf.download("phonon");
    server.close();
    files = { command: [shelf.file(SPEAKING_PROGRAM)], modelFolder: shelf.file("phonon"), voicesFolder: shelf.file("phonon-voices") };
  }, 300_000);

  afterAll(async () => {
    await Promise.all(phonons.map((phonon) => phonon.stop()));
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function service() {
    const phonon = createPhonon(files, { log: (line) => console.log(line) });
    phonons.push(phonon);
    return { phonon, speaking: createOnComputerSpeaking({ shelf, usedWithoutPick: () => "phonon" }, phonon) };
  }

  async function say(speaking: ReturnType<typeof service>["speaking"], more: Partial<Spoken> = {}) {
    const asked = performance.now(), pieces: Uint8Array[] = [];
    let firstMs = 0;
    for await (const piece of speaking.speak(sentence(more), AbortSignal.timeout(60_000))) {
      firstMs ||= performance.now() - asked;
      pieces.push(piece);
    }
    const sound = Buffer.concat(pieces);
    const samples = Float32Array.from({ length: sound.length / 2 }, (_, at) => sound.readInt16LE(at * 2) / 32_768);
    return { samples, seconds: samples.length / RATE, firstMs: Math.round(firstMs), wholeMs: Math.round(performance.now() - asked) };
  }

  it("speaks a sentence, and the next one from the same program", async () => {
    const { phonon, speaking } = service();
    const first = await say(speaking), next = await say(speaking);
    for (const { samples, seconds, firstMs, wholeMs } of [first, next]) {
      console.log(`${seconds.toFixed(2)} s of sound, the first after ${firstMs} ms, all after ${wholeMs} ms`);
      expect(seconds).toBeGreaterThan(2.5);
      expect(seconds).toBeLessThan(8);
      expect(speechLevelDb(samples, RATE)).toBeGreaterThan(-40);
    }
    if (process.env.TAKO_SPOKEN_SOUND) writeFileSync(process.env.TAKO_SPOKEN_SOUND, encodeWav(next.samples, RATE));
    expect(programsAlive(SPEAKING_PROGRAM)).toBe(1);
    await phonon.stop();
    expect(programsAlive(SPEAKING_PROGRAM)).toBe(0);
  });

  it("speaks with a picked voice", async () => {
    const { phonon, speaking } = service();
    const voices = await speaking.voices("", AbortSignal.timeout(5_000), "phonon");
    expect(voices).toHaveLength(42);
    const own = await say(speaking), picked = await say(speaking, { voice: voices.find(({ name }) => name === "Juniper")!.id });
    expect(picked.seconds).toBeGreaterThan(2.5);
    expect(Buffer.from(picked.samples.buffer).equals(Buffer.from(own.samples.buffer))).toBe(false);
    await phonon.stop();
  });

  it("ends when its input closes", async () => {
    const [program] = files.command;
    const running = spawn(program, ["--addr", "127.0.0.1:0", "--tts-model", files.modelFolder, "--voice-catalog", "", "--tts-quant", "q8", "--lang", "en", "--ends-with-stdin"], { stdio: ["pipe", "pipe", "inherit"] });
    let said = "";
    for await (const chunk of running.stdout) if ((said += chunk).includes("listening")) break;
    running.stdin.end();
    expect((await once(running, "exit"))[0]).toBe(0);
  });

  it.each(["quits", "is ended by force"])("is gone when Tako %s in the middle of a sentence", async (how) => {
    const script = path.join(dir, "tako.mjs");
    writeFileSync(script, `const { createPhonon } = await import(${JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "phonon.ts")).href)});
      for await (const _ of createPhonon(${JSON.stringify(files)}).speak(${JSON.stringify(sentence({ text: `${LINE} `.repeat(40) }))}, new AbortController().signal)) { console.log("speaking"); ${how === "quits" ? "process.exit(0)" : "setInterval(() => {}, 1_000); await new Promise(() => {});"} }`);
    const tako = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
    await once(tako.stdout, "data");
    if (how === "is ended by force") {
      expect(programsAlive(SPEAKING_PROGRAM)).toBe(1);
      tako.kill("SIGKILL");
    }
    await expect.poll(() => programsAlive(SPEAKING_PROGRAM), { timeout: 10_000 }).toBe(0);
  });

  it("speaks again soon after the program was ended from outside", async () => {
    const { phonon, speaking } = service();
    await say(speaking);
    const name = path.basename(SPEAKING_PROGRAM);
    if (process.platform === "win32") spawnSync("taskkill", ["/F", "/IM", name]);
    else spawnSync("pkill", ["-9", "-x", name]);
    const endedAt = performance.now();
    await expect.poll(() => say(speaking).then(({ seconds }) => seconds > 2.5, () => false), { timeout: 15_000 }).toBe(true);
    console.log(`spoke a whole sentence again ${Math.round(performance.now() - endedAt)} ms after it was ended`);
    await phonon.stop();
  });

  it("can be removed right after it spoke", async () => {
    const { phonon, speaking } = service();
    await say(speaking);
    await phonon.stop(() => shelf.remove("phonon"));
    expect(shelf.list()[0]!.state).toEqual({ phase: "missing" });
    expect(shelf.bytesOnDisk(["phonon"])).toBe(0);
  });
});
