import { spawn, type ChildProcess } from "node:child_process";
import { once as onceEvent } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { COPYING_MODEL_IDS, type CopyingModelId, type OwnVoicesAndWorks, type OwnVoiceWork, type WorkState } from "../../../../packages/shared/own-voices.ts";
import type { WireMessage } from "../../../../packages/shared/wire.ts";
import type { VoiceParts, VoicePresets } from "../../../../packages/shared/voice-presets.ts";
import type { LocalModelState } from "../../../../packages/shared/voice-services.ts";
import { NEUTTS_PROGRAM } from "../../local-voice/neutts-files.ts";
import { POKKA_PROGRAM } from "../../local-voice/pokka-files.ts";
import { LLAMA_SERVER } from "../../local-voice/reverb-files.ts";
import { LocalShelf } from "../../local-voice/shelf.ts";
import { encodeWav } from "../../local-voice/wav.ts";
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
const NOISE = 0.08, FRAME_MS = 20, TALKS_FOR_MS = 600, DOWNLOADED_WITHIN_MS = 8 * 60_000;
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);

const floats = (pcm: Buffer): Float32Array => Float32Array.from({ length: Math.floor(pcm.length / 2) }, (_, at) => pcm.readInt16LE(at * 2) / 32_768);

function asHeard(spoken: Buffer): Buffer {
  const step = SPOKEN_RATE / HEARD_RATE;
  return Buffer.from(Int16Array.from({ length: Math.floor(spoken.length / 2 / step) }, (_, at) => spoken.readInt16LE(Math.floor(at * step) * 2)).buffer);
}

describe.skipIf(!process.env.TAKO_REAL_CALL)("the four voices in a running Tako, downloaded from their public addresses", { timeout: 300_000 }, () => {
  let said: Uint8Array, home = "", models = "", base = "", output = "", heard: DictationStandIn, tako: ChildProcess, toldWithoutTheSwitch = "", runsOnWithoutTheSwitch = 0;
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

  async function answerOnACall(model: CopyingModelId, onceItRuns = async () => {}): Promise<{ sound: Buffer; firstMs: number }> {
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
    await onceItRuns();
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
    const begun = performance.now(), wanted: readonly string[] = [WRITES_DOWN, ...COPYING_MODEL_IDS];
    await Promise.all(wanted.map((model) => ask("POST", "voice/local/prepare", { model })));
    const notReady = async () => (await read<{ models: { id: string; bytes: number; state: LocalModelState }[] }>("GET", "voice/local")).models.filter(({ id, state }) => wanted.includes(id) && state.phase !== "ready");
    for (let left = await notReady(); left.length; left = await notReady()) {
      if (performance.now() - begun > DOWNLOADED_WITHIN_MS) throw new Error(`not ready: ${left.map(({ id, bytes, state }) => `${id} of ${bytes} ${JSON.stringify(state)}`).join(", ")}\n${output.slice(-2_000)}`);
      await sleep(1_000);
    }
    console.info(`everything ready after ${Math.round((performance.now() - begun) / 1000)} s`);
  }, DOWNLOADED_WITHIN_MS + 60_000);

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

  const NEVER_LONGER = 180_000, PRESSED = { "content-type": "application/json", "sec-fetch-site": "same-origin" };
  const ownVoices = async () => await read<OwnVoicesAndWorks>("GET", "voice/own");
  const work = async (id: string) => await read<OwnVoiceWork>("GET", `voice/own/works/${id}`);
  const bring = async (sound: Uint8Array, model: CopyingModelId, name: string) => {
    const answer = await fetch(`${base}/api/voice/own/works?${new URLSearchParams({ name, model })}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: Buffer.from(sound) });
    expect(answer.status).toBe(201);
    return (await answer.json() as OwnVoiceWork).id;
  };
  async function once<Phase extends WorkState["phase"]>(id: string, ...phases: Phase[]): Promise<Extract<WorkState, { phase: Phase }>> {
    for (const begun = performance.now(); performance.now() - begun < NEVER_LONGER; await sleep(100)) {
      const { state } = await work(id);
      if (phases.some((phase) => phase === state.phase)) return state as Extract<WorkState, { phase: Phase }>;
      if (state.phase === "failed" || state.phase === "refused") throw new Error(`${JSON.stringify(state)}\n${output.slice(-2_000)}`);
    }
    throw new Error(`still ${JSON.stringify((await work(id)).state)}\n${output.slice(-2_000)}`);
  }
  const press = (id: string, model: CopyingModelId, more: object = {}) =>
    fetch(`${base}/api/voice/own/works/${id}/make`, { method: "POST", headers: { ...PRESSED, origin: base }, body: JSON.stringify({ name: `Copy by ${model}`, model, speakerAgreed: true, keepRecording: true, dictation: { from: "local" }, ...more }) });
  const speakWith = async (own: string) => await ask("PATCH", `bots/${(await starterBot()).id}`, { voices: { own } });
  const copies = new Map<CopyingModelId, string>();

  it("opens a recording once somebody copies a voice, and says why it can't use one", async () => {
    const { sound } = await answerOnACall("pokka-mini");
    said = encodeWav(floats(Buffer.concat([sound, Buffer.alloc(SPOKEN_RATE), sound])), SPOKEN_RATE);
    const id = await bring(said, "pokka-mini", "two meetings.wav");
    await once(id, "waiting-for-yes");
    const { recording, models, name } = await work(id);
    console.log(JSON.stringify({ name, recording: { ...recording, bars: recording!.bars.length }, models }));
    expect([name, recording!.bars.length]).toEqual(["two meetings", 120]);
    expect(models.map(({ id: model, dictation }) => [model, dictation.state])).toEqual([["neutts", "online"], ["pokka-mini", "not-needed"], ["pokka", "not-needed"], ["reverb", "online"]]);
    await ask("DELETE", `voice/own/works/${id}`);
    const short = await bring(said.subarray(0, 44 + 3 * 2 * SPOKEN_RATE), "pokka-mini", "short.wav"), words = await bring(Buffer.from("not a sound at all"), "pokka-mini", "notes.txt");
    await expect.poll(async () => (await work(short)).state, { timeout: 30_000 }).toMatchObject({ phase: "refused", why: "too-little-speech", needs: 5 });
    await expect.poll(async () => (await work(words)).state, { timeout: 30_000 }).toEqual({ phase: "refused", why: "cannot-open" });
    for (const one of [short, words]) await ask("DELETE", `voice/own/works/${one}`);
    expect(readdirSync(path.join(home, ".tako", "own-voices", "works"))).toEqual([]);
  });

  it.each(COPYING_MODEL_IDS)("%s copies a voice and answers with it on a call", async (model) => {
    const id = await bring(said, model, "two meetings.wav");
    await once(id, "waiting-for-yes");
    expect((await answerTo("POST", `voice/own/works/${id}/make`, { name: "By a bot", model, speakerAgreed: true, keepRecording: true })).status).toBe(403);
    const begun = performance.now();
    expect((await press(id, model)).status).toBe(200);
    const { voice, words, part } = await once(id, "ready"), madeMs = Math.round(performance.now() - begun);
    copies.set(model, voice.id);
    await speakWith(voice.id);
    const { sound, firstMs } = await answerOnACall(model), heardIn = await wordsIn(sound);
    if (process.env.TAKO_KEEP_SOUNDS) writeFileSync(path.join(process.env.TAKO_KEEP_SOUNDS, `copy-${model}.wav`), encodeWav(floats(sound), SPOKEN_RATE));
    console.log(`${model}: made in ${madeMs} ms from ${JSON.stringify(part)}, words ${JSON.stringify(words)}; the first sound after ${Math.round(firstMs)} ms; heard "${heardIn}"`);
    expect(voice).toMatchObject({ name: `Copy by ${model}`, madeWith: model, worksWith: COPYING_MODEL_IDS });
    if (model.startsWith("pokka")) expect(words).toBeNull();
    else expect(words!.toLowerCase()).toContain("two meetings tomorrow");
    expect(heardIn).toMatch(/meetings tomorrow.*first one starts at (ten|10)/);
    expect(output).not.toMatch(/could not be made/);
  });

  it.each(COPYING_MODEL_IDS)("%s keeps the clearest of the copies it makes from a recording with noise in it", async (model) => {
    const answer = floats(Buffer.from(said.subarray(WAV_HEADER))).subarray(0, Math.floor((said.length - WAV_HEADER) / 4) - SPOKEN_RATE / 2), quiet = (seconds: number) => new Float32Array(seconds * SPOKEN_RATE);
    const joined = (...pieces: Float32Array[]) => Float32Array.from(pieces.flatMap((piece) => [...piece])), inNoise = joined(answer, quiet(0.25), answer).map((sample, at) => sample + NOISE * Math.sin(at * at * 0.37));
    const noisyUntil = inNoise.length / SPOKEN_RATE, id = await bring(encodeWav(joined(inNoise, quiet(3), answer, quiet(1), answer), SPOKEN_RATE), model, "street, then a quiet room.wav");
    await once(id, "waiting-for-yes");
    expect((await work(id)).models.find((one) => one.id === model)!.missing.parts.map(({ what }) => what).filter((what) => what === "best-copy-finder")).toHaveLength(model === COPYING_MODEL_IDS[0] ? 1 : 0);
    const begun = performance.now();
    await press(id, model);
    const { voice, part, otherParts, words } = await once(id, "ready");
    console.log(`${model}: the best of ${otherParts.length + 1} copies after ${Math.round(performance.now() - begun)} ms: ${JSON.stringify({ part, otherParts, noisyUntil, words })}`);
    expect(part.from).toBeGreaterThan(noisyUntil);
    expect(otherParts.some(({ from }) => from < noisyUntil)).toBe(true);
    expect(readdirSync(path.join(home, ".tako", "own-voices", "voices", voice.id)).map((file) => file.replace(/-\d+(?=\.voice$)/, "")).toSorted()).toEqual([`${model}.voice`, "recording.wav", "voice.json"].toSorted());
    await ask("DELETE", `voice/own/${voice.id}`);
  });

  it("speaks with a voice that another model made, and with a part and words the person chose", async () => {
    const id = copies.get("pokka-mini")!, madeFor = () => readdirSync(path.join(home, ".tako", "own-voices", "voices", id)).filter((file) => file.endsWith(".voice")).map((file) => file.split(/-\d/)[0]);
    await speakWith("");
    await ask("PATCH", "voice/settings", { dictationHears: { from: "local" } });
    expect(madeFor()).toEqual(["pokka-mini"]);
    const { sound: afterThePick } = await answerOnACall("neutts", async () => { await speakWith(id); });
    expect(await wordsIn(afterThePick)).toContain("meetings tomorrow");
    expect(madeFor().toSorted(), "picked during the call and heard in it").toEqual(["neutts", "pokka-mini"]);
    const { id: again } = await read<OwnVoiceWork>("POST", `voice/own/${copies.get("reverb")!}/again`, { part: { from: 0, to: 3.5 }, words: "You have two meetings tomorrow." });
    expect(await once(again, "ready")).toMatchObject({ part: { from: 0, to: 3.5 }, words: "You have two meetings tomorrow." });
    expect((await ownVoices()).voices).toHaveLength(4);
  });

  it("copies a voice from a file in the chat when a bot is asked, once the person presses, and tells the bot", async () => {
    const bot = await starterBot(), botCalls = (action: string, input: object) => writeFileSync(functions(), JSON.stringify([{ tool: "tako_action", arguments: { action, input } }]));
    const messages = async () => (await read<{ messages: WireMessage[] }>("GET", `threads/${bot.threadId}/messages?limit=200`)).messages;
    const cards = async () => (await messages()).flatMap(({ ownVoice }) => ownVoice ?? []), saidByBot = async () => (await messages()).filter(({ role, kind, text }) => role === "bot" && kind === "text" && text).length;
    const { path: file } = await (await fetch(`${base}/api/files?name=note.wav`, { method: "POST", headers: { "content-type": "audio/wav" }, body: Buffer.from(said) })).json() as { path: string };
    const atFirst = await saidByBot();
    botCalls("voice.own-copy", { attachment: "note.wav", model: "pokka-mini", name: "From the chat" });
    await ask("POST", `bots/${bot.id}/messages`, { threadId: bot.threadId, text: `Copy this voice.\n\n<attached-file path="${file}" name="note.wav" />` });
    await expect.poll(async () => (await cards()).length, { timeout: 60_000, message: output.slice(-2_000) }).toBe(1);
    const [card] = await cards(), id = card!.show === "work" ? card!.work : "";
    expect(await work(id)).toMatchObject({ name: "From the chat", state: { phase: "waiting-for-yes" }, askedBy: { threadId: bot.threadId } });
    rmSync(functions());
    await expect.poll(saidByBot, { timeout: 30_000 }).toBeGreaterThan(atFirst);
    const before = await saidByBot();
    expect((await press(id, "pokka-mini", { name: "From the chat" })).status).toBe(200);
    const { voice } = await once(id, "ready");
    await expect.poll(async () => (await cards())[0], { timeout: 30_000 }).toMatchObject({ ended: { as: "made", name: "From the chat", voice: voice.id } });
    await expect.poll(saidByBot, { timeout: 60_000, message: "the bot has a turn of its own once the voice is made" }).toBeGreaterThan(before);
    await ask("POST", `voice/own/works/${id}/again`, { part: { from: 0, to: 6 } });
    await ask("DELETE", `voice/own/works/${id}`);
    expect((await cards())[0], "a second take that is cancelled leaves the voice").toMatchObject({ ended: { as: "made", voice: voice.id } });
    await ask("DELETE", `voice/own/${voice.id}`);
  });

  it("makes a voice from one recording at a time", async () => {
    const id = copies.get("neutts")!, { id: first } = (await ownVoices()).works.find(({ state }) => state.phase === "ready" && state.voice.id === id)!;
    const recorded = await fetch(`${base}/api/voice/own/works/${first}/recording?name=newer.wav`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: Buffer.from(said) });
    expect(recorded.status).toBe(200);
    await once(first, "waiting-for-yes");
    const { id: older } = await read<OwnVoiceWork>("POST", `voice/own/${id}/again`, {}), upload = (work: string) => fetch(`${base}/api/voice/own/works/${work}/recording?name=late.wav`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: Buffer.from(said) });
    expect((await upload(older)).status).toBe(409);
    expect((await read<OwnVoiceWork>("GET", `voice/own/${id}/work`)).id).toBe(older);
    expect((await press(first, "neutts")).status).toBe(409);
    await once(older, "ready");
    expect((await press(first, "neutts")).status).toBe(200);
    await once(first, "ready");
    expect((await ownVoices()).voices.find((voice) => voice.id === id)!.recording!.name).toBe("newer.wav");
  });

  it("goes on after Tako was killed in the middle, and stops for good when it is cancelled", async () => {
    const id = await bring(said, "neutts", "again.wav");
    await once(id, "waiting-for-yes");
    await press(id, "neutts", { keepRecording: false });
    tako.kill("SIGKILL");
    await onceEvent(tako, "close");
    await start({ TAKO_FOUR_VOICES: "1" });
    const { voice } = await once(id, "ready");
    expect(voice).toMatchObject({ recording: null, worksWith: ["neutts"] });
    const cancelled = await bring(said, "neutts", "never.wav");
    await once(cancelled, "waiting-for-yes");
    await press(cancelled, "neutts");
    await ask("DELETE", `voice/own/works/${cancelled}`);
    await sleep(2_000);
    expect((await ownVoices()).voices).toHaveLength(5);
  });

  it("lets a voice be heard while no calls are set up, and making one sets them up", async () => {
    await ask("PUT", "voice/presets/in-use", { id: null });
    const { threadId } = await starterBot(), inUse = async () => (await read<VoicePresets>("GET", "voice/presets")).inUse;
    const sample = Buffer.from(await (await ask("POST", `threads/${threadId}/voice-sample`, { voice: copies.get("pokka-mini") })).arrayBuffer());
    expect(await wordsIn(sample.subarray(WAV_HEADER))).toContain("how i sound");
    expect(await inUse()).toBeNull();
    await ask("PUT", "voice/presets/in-use", { id: "pokka-mini" });
    const unknown = await answerTo("POST", `threads/${threadId}/voice-sample`, { voice: "own-of-nobody" });
    expect([unknown.status, await unknown.json()], "no other voice is played in its place").toMatchObject([409, { code: "own-voice-gone" }]);
    await ask("PUT", "voice/presets/in-use", { id: null });
    const id = await bring(said, "pokka-mini", "first.wav");
    await once(id, "waiting-for-yes");
    await press(id, "pokka-mini");
    await once(id, "ready");
    await expect.poll(inUse, { timeout: 30_000 }).not.toBeNull();
    expect((await read<{ inUse: { list: string } }>("GET", "voice/presets/in-use/voices")).inUse.list).toBe("pokka-mini");
  });

  it("leaves nothing of the voices a person deletes", async () => {
    await ask("PUT", "voice/presets/in-use", { id: "pokka-mini" });
    const spoken = copies.get("pokka-mini")!;
    await speakWith(spoken);
    const { nowSpeakWith } = await read<{ nowSpeakWith: { voice: string }[] }>("DELETE", `voice/own/${spoken}`);
    expect(nowSpeakWith).toEqual([{ botId: (await starterBot()).id, name: expect.any(String), voice: expect.stringMatching(/./) }]);
    for (const { id } of (await ownVoices()).voices) await ask("DELETE", `voice/own/${id}`);
    expect(await ownVoices()).toEqual({ voices: [], works: [] });
    for (const folder of ["voices", "works"]) expect(readdirSync(path.join(home, ".tako", "own-voices", folder))).toEqual([]);
  });

  it("keeps what a voice was told to run on over a restart", async () => {
    await answerOnACall("pokka-mini");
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
    const ended = onceEvent(tako, "close");
    tako.kill("SIGKILL");
    await ended;
    await expect.poll(alive, { timeout: 15_000 }).toBe(0);
    await start({ TAKO_FOUR_VOICES: "1" });
    for (const model of [...COPYING_MODEL_IDS, "voice-copying", "neutts-voice-maker", "best-copy-finder"]) await ask("DELETE", `voice/local?model=${model}`);
    const left = readdirSync(models, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map(({ parentPath, name }) => path.relative(models, path.join(parentPath, name)));
    expect(left.filter((file) => /neutts|pokka|reverb|llama|copying|likeness|peel/i.test(file) && !file.startsWith("runs-on"))).toEqual([]);
  });
});
