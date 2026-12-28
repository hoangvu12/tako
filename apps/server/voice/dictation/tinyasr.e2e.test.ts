import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { LocalShelf } from "../../local-voice/shelf.ts";
import { HEARING_PROGRAM } from "../../local-voice/tinyasr-files.ts";
import { programsAlive } from "../stand-in/programs-alive.ts";
import type { DictationEvent } from "./contract.ts";
import { createTinyAsrDictation } from "./tinyasr.ts";

const RECORDINGS = "https://raw.githubusercontent.com/hoangvu12/tako-hear/df182bcbe252666d00f0a353a92bb37ab5088dbb/test/recordings";
const WAV_HEADER = 44, TENTH_OF_A_SECOND = 3_200;
const ENGLISH = "tinyasr-en-es-it-pt", VIETNAMESE = "tinyasr-vi";

describe.skipIf(!process.env.TAKO_REAL_HEARING)("TinyASR's real program, in a folder with a Vietnamese name", { timeout: 120_000 }, () => {
  let dir: string, shelf: LocalShelf, english: Buffer, vietnamese: Buffer;

  beforeAll(async () => {
    const recording = async (name: string) => Buffer.from(await (await fetch(`${RECORDINGS}/${name}.wav`)).arrayBuffer()).subarray(WAV_HEADER);
    dir = mkdtempSync(path.join(tmpdir(), "tako-Nguyễn Thị Ánh-"));
    shelf = new LocalShelf({ dir });
    [english, vietnamese] = await Promise.all([recording("english"), recording("vietnamese")]);
    await shelf.download(ENGLISH);
    await shelf.download(VIETNAMESE);
  }, 300_000);

  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  async function hear(sound: Buffer, language: string) {
    const events: DictationEvent[] = [];
    const line = await createTinyAsrDictation({ shelf }).open({ key: "", language, likelyLanguages: ["en", "vi"], vocabulary: [], personWroteWords: false }, (event) => events.push(event), new AbortController().signal);
    for (let at = 0; at < sound.length; at += TENTH_OF_A_SECOND) {
      line.sound(sound.subarray(at, at + TENTH_OF_A_SECOND));
      await sleep(100);
    }
    const stoppedAt = performance.now();
    line.finish();
    await expect.poll(() => events.at(-1)?.type, { timeout: 60_000, interval: 10 }).toBe("done");
    const { text } = events.at(-1) as Extract<DictationEvent, { type: "done" }>;
    console.log(`${language}: "${text}" ${Math.round(performance.now() - stoppedAt)} ms after the last sound`);
    return { text: text.toLowerCase(), shownWhileSpeaking: events.some(({ type }) => type === "words") };
  }

  it("writes down English and Vietnamese spoken at an ordinary pace", async () => {
    const spoken = await hear(english, "en");
    expect(spoken.text).toContain("ask not what your country can do for you");
    expect(spoken.shownWhileSpeaking).toBe(true);
    expect((await hear(vietnamese, "vi")).text).toContain("trí tuệ nhân tạo");
  });

  it("finds out by itself which language is spoken", async () => {
    expect((await hear(vietnamese, "auto")).text).toContain("trí tuệ nhân tạo");
    expect((await hear(english, "auto")).text).toContain("ask not what your country can do for you");
    await expect.poll(() => programsAlive(HEARING_PROGRAM)).toBe(0);
  });

  it.each(["quits", "is ended by force"])("is gone when Tako %s while someone speaks", async (how) => {
    const script = path.join(dir, "tako.mjs"), moduleAt = (file: string) => JSON.stringify(pathToFileURL(path.join(import.meta.dirname, file)).href);
    writeFileSync(script, `const { LocalShelf } = await import(${moduleAt("../../local-voice/shelf.ts")}), { createTinyAsrDictation } = await import(${moduleAt("tinyasr.ts")});
      const line = await createTinyAsrDictation({ shelf: new LocalShelf({ dir: ${JSON.stringify(dir)} }) }).open({ key: "", language: "en", vocabulary: [], personWroteWords: false }, () => {}, new AbortController().signal);
      console.log("listening");
      setInterval(() => line.sound(new Uint8Array(${TENTH_OF_A_SECOND})), 100);
      ${how === "quits" ? "setTimeout(() => process.exit(0), 1_000);" : ""}`);
    const tako = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
    await once(tako.stdout, "data");
    expect(programsAlive(HEARING_PROGRAM)).toBe(1);
    if (how === "is ended by force") tako.kill("SIGKILL");
    await expect.poll(() => programsAlive(HEARING_PROGRAM), { timeout: 10_000 }).toBe(0);
  });
});
