import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { COPYING_MODEL_IDS, type CopyingModelId } from "../../../../packages/shared/own-voices.ts";
import type { VoiceParts } from "../../../../packages/shared/voice-presets.ts";
import { NEUTTS_PROGRAM } from "../../local-voice/neutts-files.ts";
import { POKKA_PROGRAM } from "../../local-voice/pokka-files.ts";
import { LLAMA_SERVER } from "../../local-voice/reverb-files.ts";
import { LocalShelf } from "../../local-voice/shelf.ts";
import { removeTempDir, waitForExit } from "../../testing/cleanup.ts";
import { freePortBlock } from "../../testing/ports.ts";
import type { DictationEvent } from "../dictation/contract.ts";
import { createTinyAsrDictation } from "../dictation/tinyasr.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { joinSound } from "../stand-in/page.ts";
import { programsAlive } from "../stand-in/programs-alive.ts";
import { SPOKEN_RATE } from "./contract.ts";

const WRITES_DOWN = "tinyasr-en-es-it-pt", HEARD_RATE = 16_000, WAV_HEADER = 44;
const ANSWER = "You have two meetings tomorrow, and the first one starts at ten.";
const PROGRAMS: Readonly<Record<CopyingModelId, string>> = { neutts: NEUTTS_PROGRAM, "pokka-mini": POKKA_PROGRAM, pokka: POKKA_PROGRAM, reverb: LLAMA_SERVER };
const FAKE_CLAUDE = fileURLToPath(new URL("../../testing/fake-claude-cli.ts", import.meta.url)), SERVER = fileURLToPath(new URL("../../index.ts", import.meta.url));
const FRAME_MS = 20, TALKS_FOR_MS = 600;
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);

function asHeard(spoken: Buffer): Buffer {
  const step = SPOKEN_RATE / HEARD_RATE;
  return Buffer.from(Int16Array.from({ length: Math.floor(spoken.length / 2 / step) }, (_, at) => spoken.readInt16LE(Math.floor(at * step) * 2)).buffer);
}

describe.skipIf(!process.env.TAKO_REAL_CALL)("the four voices in a running Tako, downloaded from their public addresses", { timeout: 300_000 }, () => {
  let home = "", models = "", base = "", output = "", heard: DictationStandIn, tako: ChildProcess, toldWithoutTheSwitch = "", runsOnWithoutTheSwitch = 0;
  const functions = () => path.join(home, "functions.json");

  async function start(switches: NodeJS.ProcessEnv): Promise<void> {
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    tako = spawn(process.execPath, [SERVER], {
      env: {
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot, TEMP: tmpdir(), TMP: tmpdir() } : {}), PATH: process.env.PATH, HOME: home, USERPROFILE: home, TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1), TAKO_DICTATION_API: heard.url, TAKO_VOICE_MODELS_DIR: models, TAKO_DEV_TRUST_LOCAL_BROWSER: "1", TAKO_NO_TEST_BOTS: "1", ...switches,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [tako.stdout!, tako.stderr!]) stream.on("data", (chunk) => { output += chunk; });
    while (!await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false)) {
      if (tako.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
      await sleep(150);
    }
  }
  const answerTo = (method: string, place: string, body?: unknown) =>
    fetch(`${base}/api/${place}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
  const ask = async (method: string, place: string, body?: unknown) => {
    const response = await answerTo(method, place, body);
    if (!response.ok) throw new Error(`${response.status} to ${method} ${place}: ${(await response.text()).slice(0, 300)}`);
    return response;
  };
  const read = async <Answer>(method: string, place: string, body?: unknown) => await (await ask(method, place, body)).json() as Answer;
  const starterBot = async () => (await read<{ bots: { id: string; threadId: string }[] }>("GET", "bots")).bots[0]!;
  const offered = async () => (await read<VoiceParts>("GET", "voice/parts")).speaks.find(({ from }) => from === "local")!.models;
  const alive = () => Object.values(PROGRAMS).reduce((sum, program) => sum + programsAlive(program), 0);

  async function wordsIn(spoken: Buffer, language = "en"): Promise<string> {
    const events: DictationEvent[] = [];
    const line = await createTinyAsrDictation({ shelf: new LocalShelf({ dir: models }) }).open({ key: "", language, likelyLanguages: [language], vocabulary: [], personWroteWords: false }, (event) => events.push(event), new AbortController().signal);
    line.sound(asHeard(spoken));
    line.finish();
    await expect.poll(() => events.at(-1)?.type, { timeout: 60_000 }).toBe("done");
    return (events.at(-1) as Extract<DictationEvent, { type: "done" }>).text.toLowerCase();
  }

  async function answerOnACall(model: CopyingModelId): Promise<{ sound: Buffer; firstMs: number }> {
    writeFileSync(functions(), JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }]));
    await ask("PUT", "voice/presets/in-use", { id: model });
    const bot = await starterBot();
    const { call: { callId } } = await read<{ call: { callId: string } }>("POST", "voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop" });
    rmSync(functions());
    const page = await joinSound(base, callId), pieces: Buffer[] = [], begun = performance.now();
    let frames = 0, firstMs = 0;
    page.socket.on("message", (data, isSound) => {
      if (!isSound) return;
      firstMs ||= performance.now() - begun - TALKS_FOR_MS;
      pieces.push(data as Buffer);
    });
    heard.script.push("What is on tomorrow?");
    const microphone = setInterval(() => {
      for (; frames * FRAME_MS <= performance.now() - begun; frames += 1) page.socket.send(frames * FRAME_MS < TALKS_FOR_MS ? LOUD : QUIET);
    }, 5);
    try {
      await expect.poll(() => page.of("voice-end").length, { timeout: 90_000, message: output.slice(-2_000) }).toBeGreaterThan(0);
      return { sound: Buffer.concat(pieces), firstMs };
    } finally {
      clearInterval(microphone);
      page.socket.close();
      await ask("POST", "voice/call/end", { callId });
    }
  }

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    home = mkdtempSync(path.join(tmpdir(), "tako-four-voices-"));
    models = path.join(home, "Nguyễn Thị Ánh");
    mkdirSync(path.join(home, ".tako"));
    writeFileSync(path.join(home, ".tako", "config.json"), JSON.stringify({
      tts: { deepgramKey: STAND_IN_KEYS.good }, features: { llmThreadTitles: false }, defaultModelSelection: { instanceId: "claude", model: "claude-haiku-5-5" }, defaultModelChosen: true,
      voice: { pause: "eager", presets: COPYING_MODEL_IDS.map((model) => ({ id: model, name: model, parts: { hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: "local", model } } })) },
      instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_REPLIES: JSON.stringify([ANSWER]), FAKE_CLAUDE_MCP_TOOLS_FILE: functions(), FAKE_CLAUDE_MCP_REPLY: "1" } } },
    }));
    heard = await startDictationStandIn();
    await start({});
    toldWithoutTheSwitch = (await Promise.all(["voice/local", "voice/parts", "voice/services"].map(async (place) => (await ask("GET", place)).text()))).join("\n");
    runsOnWithoutTheSwitch = (await answerTo("PUT", "voice/local/runs-on", { model: "pokka", on: "cpu" })).status;
    await waitForExit(tako, { signal: "SIGTERM" });
    await start({ TAKO_FOUR_VOICES: "1" });
    await Promise.all([WRITES_DOWN, ...COPYING_MODEL_IDS].map((model) => ask("POST", "voice/local/prepare", { model, wait: true })));
  }, 400_000);

  afterAll(async () => {
    if (tako) await waitForExit(tako, { signal: "SIGTERM" });
    await heard?.stop();
    if (home) await removeTempDir(home);
  });

  it("knows nothing of them while the switch is off", () => {
    expect(toldWithoutTheSwitch).not.toMatch(/neutts|pokka|reverb/i);
    expect(runsOnWithoutTheSwitch).toBe(404);
  });

  it("has all four ready once they are downloaded", async () => {
    const here = (await offered()).filter(({ id }) => id in PROGRAMS);
    console.log(JSON.stringify(here.map(({ id, onComputer }) => ({ id, ...onComputer }))));
    expect(here.map(({ onComputer }) => onComputer?.state.phase)).toEqual(["ready", "ready", "ready", "ready"]);
  });

  it.each(COPYING_MODEL_IDS)("%s answers on a call and says a voice's sentence", async (model) => {
    const { sound, firstMs } = await answerOnACall(model), words = await wordsIn(sound);
    const { inUse } = await read<{ inUse: { voices: { id: string; languages?: string[] }[] } }>("GET", "voice/presets/in-use/voices");
    const sampleIn = async (language: string) => {
      const { id: voice } = inUse.voices.find(({ languages }) => languages?.includes(language))!;
      const sample = Buffer.from(await (await ask("POST", `threads/${(await starterBot()).threadId}/voice-sample`, { voice })).arrayBuffer());
      return wordsIn(sample.subarray(WAV_HEADER), language);
    };
    const english = await sampleIn("en"), spanish = await sampleIn("es");
    console.log(`${model}: ${(sound.length / 2 / SPOKEN_RATE).toFixed(1)} s of sound, the first after ${Math.round(firstMs)} ms; heard "${words}" then "${english}" and "${spanish}"`);
    expect(words).toMatch(/meetings tomorrow.*first one starts at (ten|10)/);
    expect(english).toContain("how i sound");
    expect(spanish).toMatch(/as[ií] sue/);
  });

  it("keeps what a voice was told to run on over a restart", async () => {
    const pokka = async () => (await offered()).find(({ id }) => id === "pokka-mini")!.onComputer!.runsOn;
    expect((await offered()).find(({ id }) => id === "neutts")!.onComputer!.runsOn).toEqual({ choice: "none", why: "model-has-no-gpu-version" });
    if ((await pokka())?.choice !== "open") return expect((await answerTo("PUT", "voice/local/runs-on", { model: "pokka-mini", on: "cpu" })).status).toBe(409);
    await ask("PUT", "voice/local/runs-on", { model: "pokka-mini", on: "cpu" });
    await waitForExit(tako, { signal: "SIGTERM" });
    await start({ TAKO_FOUR_VOICES: "1" });
    expect(await pokka()).toMatchObject({ picked: "cpu", now: "cpu" });
  });

  it("ends every program when Tako is killed, and leaves nothing of a voice that is removed", async () => {
    for (const model of COPYING_MODEL_IDS) await answerOnACall(model);
    expect(alive()).toBeGreaterThan(3);
    const ended = once(tako, "close");
    tako.kill("SIGKILL");
    await ended;
    await expect.poll(alive, { timeout: 15_000 }).toBe(0);
    await start({ TAKO_FOUR_VOICES: "1" });
    for (const model of COPYING_MODEL_IDS) await ask("DELETE", `voice/local?model=${model}`);
    const left = readdirSync(models, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map(({ parentPath, name }) => path.relative(models, path.join(parentPath, name)));
    expect(left.filter((file) => /neutts|pokka|reverb|llama/i.test(file) && !file.startsWith("runs-on"))).toEqual([]);
  });
});
