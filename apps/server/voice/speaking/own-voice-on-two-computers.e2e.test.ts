import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { OwnVoicesAndWorks, OwnVoiceWork } from "../../../../packages/shared/own-voices.ts";
import type { WireBot } from "../../../../packages/shared/wire.ts";
import { LocalShelf } from "../../local-voice/shelf.ts";
import { encodeWav } from "../../local-voice/wav.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../../testing/linked-servers.ts";
import type { DictationEvent } from "../dictation/contract.ts";
import { createTinyAsrDictation } from "../dictation/tinyasr.ts";
import type { SavedVoice } from "../own/voices.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { joinSound } from "../stand-in/page.ts";
import { SPOKEN_RATE } from "./contract.ts";

const WRITES_DOWN = "tinyasr-en-es-it-pt", HEARD_RATE = 16_000, WAV_HEADER = 44, FRAME_MS = 20, TALKS_FOR_MS = 600, SHARED = ["own-voices", "from-other-computers"];
const ANSWER = "You have two meetings tomorrow, and the first one starts at ten.", FAKE_CLAUDE = path.join(import.meta.dirname, "..", "..", "testing", "fake-claude-cli.ts");
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);
const SOON = { timeout: 90_000, interval: 250 };

describe.skipIf(!process.env.TAKO_REAL_CALL || process.platform === "darwin")("a voice made on one computer, spoken by a bot on another", { timeout: 240_000 }, () => {
  let linked: LinkedServers, here: LinkedServer, there: LinkedServer, scratch: string, functions: string, bot: WireBot, heard: DictationStandIn, voice: string;
  const send = (server: LinkedServer, method: string, place: string, body?: object | Uint8Array) => fetch(`${server.url}/api/${place}`, {
    method, headers: { origin: server.url, "sec-fetch-site": "same-origin", "content-type": body instanceof Uint8Array ? "application/octet-stream" : "application/json" }, ...(body ? { body: body instanceof Uint8Array ? Buffer.from(body) : JSON.stringify(body) } : {}),
  });
  const ask = async (server: LinkedServer, method: string, place: string, body?: object | Uint8Array) => {
    const answer = await send(server, method, place, body);
    if (!answer.ok) throw new Error(`${answer.status} to ${method} ${place}: ${await answer.text()}\n${readFileSync(server.logPath, "utf8").slice(-2_000)}`);
    return answer;
  };
  const read = async <Answer>(server: LinkedServer, method: string, place: string, body?: object | Uint8Array) => await (await ask(server, method, place, body)).json() as Answer;

  async function wordsIn(pcm: Buffer): Promise<string> {
    const events: DictationEvent[] = [], step = SPOKEN_RATE / HEARD_RATE;
    const line = await createTinyAsrDictation({ shelf: new LocalShelf({ dir: path.join(scratch, "models") }) }).open({ key: "", language: "en", likelyLanguages: ["en"], vocabulary: [], personWroteWords: false }, (event) => events.push(event), new AbortController().signal);
    line.sound(Buffer.from(Int16Array.from({ length: Math.floor(pcm.length / 2 / step) }, (_, at) => pcm.readInt16LE(Math.floor(at * step) * 2)).buffer));
    line.finish();
    await expect.poll(() => events.at(-1)?.type, SOON).toBe("done");
    return (events.at(-1) as Extract<DictationEvent, { type: "done" }>).text.toLowerCase();
  }
  const sampleOf = async (server: LinkedServer, threadId: string, id: string) => Buffer.from(await (await ask(server, "POST", `threads/${threadId}/voice-sample`, { voice: id })).arrayBuffer()).subarray(WAV_HEADER);
  const broughtTo = () => path.join(there.dataDir, ...SHARED, here.id, voice);
  const brought = () => JSON.parse(readFileSync(path.join(broughtTo(), "voice.json"), "utf8")) as SavedVoice;
  const once = async (id: string, phase: OwnVoiceWork["state"]["phase"]) => {
    await expect.poll(async () => (await read<OwnVoiceWork>(here, "GET", `voice/own/works/${id}`)).state.phase, SOON).toBe(phase);
    return (await read<OwnVoiceWork>(here, "GET", `voice/own/works/${id}`)).state;
  };

  beforeAll(async () => {
    scratch = mkdtempSync(path.join(tmpdir(), "tako-two-computers-"));
    functions = path.join(scratch, "functions.json");
    heard = await startDictationStandIn();
    const parts = { hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: "local", model: "pokka-mini" } };
    linked = await launchLinkedServers(["desktop-d", "server-a"], {
      env: { TAKO_NO_TEST_BOTS: "1", TAKO_FOUR_VOICES: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1", TAKO_VOICE_MODELS_DIR: path.join(scratch, "models"), TAKO_DICTATION_API: heard.url },
      instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_REPLIES: JSON.stringify([ANSWER]), FAKE_CLAUDE_MCP_TOOLS_FILE: functions, FAKE_CLAUDE_MCP_REPLY: "1" } } },
    });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
    writeFileSync(functions, JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }]));
    for (const server of [here, there]) {
      await server.stop();
      const file = path.join(server.dataDir, "config.json"), config = JSON.parse(readFileSync(file, "utf8"));
      writeFileSync(file, JSON.stringify({ ...config, tts: { deepgramKey: STAND_IN_KEYS.good }, features: { llmThreadTitles: false }, defaultModelSelection: { instanceId: "claude", model: "claude-haiku-5-5" }, defaultModelChosen: true, voice: { ...config.voice, pause: "eager", callPreset: "own", presets: [{ id: "own", name: "own", parts }] } }));
      await server.start();
      await ask(server, "PUT", "voice/presets/in-use", { id: "own" });
    }
    writeFileSync(functions, "[]");
    const wanted = [WRITES_DOWN, "pokka-mini", "voice-copying"];
    for (const model of wanted) await ask(here, "POST", "voice/local/prepare", { model });
    await vi.waitFor(async () => expect((await read<{ models: { id: string; state: { phase: string } }[] }>(here, "GET", "voice/local")).models.filter(({ id, state }) => wanted.includes(id) && state.phase !== "ready")).toEqual([]), { timeout: 240_000, interval: 1_000 });
    bot = (await read<{ bot: WireBot }>(there, "POST", "bots", { name: "Rio" })).bot;
    await vi.waitFor(async () => expect((await read<{ bots: WireBot[] }>(here, "GET", "bots?messages=0")).bots.map(({ id }) => id)).toContain(bot.id), SOON);
  }, 360_000);
  afterAll(async () => {
    await linked?.close();
    await heard?.stop();
    await removeTempDir(scratch);
  });

  it("is made here and picked here for the bot there", async () => {
    const mine = (await read<{ bot: WireBot }>(here, "POST", "bots", { name: "Nova" })).bot, { inUse } = await read<{ inUse: { voices: { id: string; languages?: string[] }[] } }>(here, "GET", "voice/presets/in-use/voices");
    const said = await sampleOf(here, mine.threadId, inUse.voices.find(({ languages }) => languages?.includes("en"))!.id), pcm = Buffer.concat(Array.from({ length: 4 }, () => [said, Buffer.alloc(SPOKEN_RATE / 2)]).flat());
    const sound = encodeWav(Float32Array.from({ length: pcm.length / 2 }, (_, at) => pcm.readInt16LE(at * 2) / 32_768), SPOKEN_RATE);
    const { id } = await read<OwnVoiceWork>(here, "POST", "voice/own/works?name=note.wav&model=pokka-mini", sound);
    await once(id, "waiting-for-yes");
    await ask(here, "POST", `voice/own/works/${id}/make`, { name: "Ada", model: "pokka-mini", speakerAgreed: true, keepRecording: true });
    const made = await once(id, "ready");
    voice = made.phase === "ready" ? made.voice.id : "";
    await ask(here, "PATCH", `bots/${bot.id}`, { voices: { own: voice } });
    expect(existsSync(broughtTo())).toBe(false);
  });

  it("answers on a call there with it, and keeps only the part it was made from", async () => {
    writeFileSync(functions, JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }]));
    const { call: { callId } } = await read<{ call: { callId: string } }>(there, "POST", "voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop" });
    writeFileSync(functions, "[]");
    const page = await joinSound(there.url, callId), pieces: Buffer[] = [], begun = performance.now();
    page.socket.on("message", (data, isSound) => { if (isSound) pieces.push(data as Buffer); });
    heard.script.push("What is on tomorrow?");
    let frames = 0;
    const microphone = setInterval(() => { for (; frames * FRAME_MS <= performance.now() - begun; frames += 1) page.socket.send(frames * FRAME_MS < TALKS_FOR_MS ? LOUD : QUIET); }, 5);
    await expect.poll(() => page.of("voice-end").length, SOON).toBeGreaterThan(0).finally(() => clearInterval(microphone));
    page.socket.close();
    expect(await wordsIn(Buffer.concat(pieces))).toContain("meetings tomorrow");
    expect(readdirSync(broughtTo()).filter((file) => file.endsWith(".voice"))).toEqual([`pokka-mini-${brought().madeAt}.voice`]);
    expect(brought()).toMatchObject({ name: "Ada", part: { from: 0 }, otherParts: [] });
    expect((statSync(path.join(broughtTo(), "recording.wav")).size - WAV_HEADER) / 2 / SPOKEN_RATE).toBeCloseTo(brought().part.to, 1);
    expect((await read<OwnVoicesAndWorks>(there, "GET", "voice/own")).voices, "the voice belongs to the computer it was made on").toEqual([]);
    expect(await wordsIn(await sampleOf(here, bot.threadId, voice))).toContain("how i sound");
  });

  it("follows a new take, and is gone there when the person deleted it here while that computer was off", async () => {
    const before = brought().madeAt, { id } = await read<OwnVoiceWork>(here, "POST", `voice/own/${voice}/again`, { part: { from: 0, to: 6 } });
    await once(id, "ready");
    await expect.poll(() => brought().madeAt, SOON).toBeGreaterThan(before);
    await there.stop();
    await ask(here, "DELETE", `voice/own/${voice}`);
    expect(existsSync(broughtTo())).toBe(true);
    await there.start();
    await expect.poll(() => existsSync(broughtTo()), SOON).toBe(false);
  });
});
