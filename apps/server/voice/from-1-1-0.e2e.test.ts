import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { afterEach, beforeAll, beforeEach, afterAll, describe, expect, it } from "vite-plus/test";

import type { DictationFrame } from "../../../packages/shared/voice-dictation.ts";
import type { CallVoiceOnDevice, VoiceParts, VoicePresets } from "../../../packages/shared/voice-presets.ts";
import type { VoiceSettings } from "../../../packages/shared/voice-services.ts";
import type { VoicesInUse } from "../../../packages/shared/wire.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "./stand-in/dictation.ts";
import { joinSound } from "./stand-in/page.ts";
import { startVoiceFilesStandIn } from "./stand-in/voice-files.ts";
import { loudnessOf } from "./stand-in/voice-loudness.ts";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const { good: key } = STAND_IN_KEYS;
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const FRAME_MS = 20;
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);

const RUNTIME_KEPT_BY_1_1_0: Readonly<Record<string, ReadonlyArray<readonly [file: string, bytes: number]>>> = {
  "linux-x64": [["runtime/libonnxruntime.so.1", 29_345_384], ["runtime/onnxruntime_binding.node", 519_712]],
  "linux-arm64": [["runtime/libonnxruntime.so.1", 25_266_408], ["runtime/onnxruntime_binding.node", 551_752]],
  "darwin-arm64": [["runtime/libonnxruntime.1.dylib", 44_797_256], ["runtime/onnxruntime_binding.node", 323_512]],
};
const KEPT_BY_1_1_0: ReadonlyArray<readonly [file: string, bytes: number]> = [
  ...RUNTIME_KEPT_BY_1_1_0[`${process.platform}-${process.arch}`] ?? [],
  ["moonshine/encoder_model_quantized.onnx", 20_513_063], ["moonshine/decoder_model_merged_quantized.onnx", 42_498_870], ["moonshine/tokenizer.json", 3_761_754],
  ["kokoro/model_quantized.onnx", 92_361_116], ["kokoro/tokenizer.json", 3_497],
  ...["af_heart", "af_bella", "af_sarah", "am_michael", "am_fenrir", "am_puck", "bf_emma", "bm_george"].map((voice) => [`kokoro/voices/${voice}.bin`, 522_240] as const),
  ["lexicon/us_gold.json", 3_000_469], ["lexicon/us_silver.json", 3_099_517], ["lexicon/cmu_misaki_us.json", 3_418_388],
];
const WHERE_1_1_0_KEPT_THEM = process.platform === "darwin" ? ["Library", "Caches", "io.github.hoangvu12.tako", "voice"] : [".cache", "tako", "voice"];

const SHARED = { language: "en", pause: "patient", words: ["Tako"], readTypedReplies: false, idleMinutes: 9 };

describe.skipIf(process.platform === "win32")("a settings file saved by version 1.1.0", () => {
  let heard: DictationStandIn, child: ChildProcess | null = null, home = "", base = "", output = "";

  const read = async <Answer>(path: string) => (await (await fetch(`${base}${path}`)).json()) as Answer;
  const voice = async () => (await read<{ voice: VoiceSettings }>("/api/config")).voice;
  const presets = () => read<VoicePresets>("/api/voice/presets");
  const onDisk = () => JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8")).voice as Record<string, unknown>;

  const newHome = () => { home = mkdtempSync(join(tmpdir(), "tako-from-1-1-0-")); };

  async function startedFrom(saved: Record<string, unknown>, { entry = "index.ts", env = { TAKO_VOICE_MODELS_DIR: join(home, "voice") } as Record<string, string> } = {}): Promise<void> {
    mkdirSync(join(home, ".tako"));
    writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({ tts: { deepgramKey: key, geminiKey: key }, features: { llmThreadTitles: false }, ...saved }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    output = "";
    child = spawn(process.execPath, [join(SERVER_DIR, entry)], {
      cwd: join(SERVER_DIR, "..", ".."), stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}), HOME: home, USERPROFILE: home, TAKO_DICTATION_API: heard.url,
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1), TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1", TAKO_NO_TEST_BOTS: "1", ...env,
      },
    });
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => (output += chunk));
    for (const deadline = Date.now() + 90_000; !await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false);) {
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`the server never came up. output:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  async function dictate(sentence: string): Promise<DictationFrame | number> {
    heard.script.push(sentence);
    const page = new WebSocket(`${base.replace("http", "ws")}/api/voice/dictation`, { origin: base });
    const frames: DictationFrame[] = [];
    page.on("message", (data) => frames.push(JSON.parse(String(data)) as DictationFrame));
    const refused = await new Promise<number | null>((resolve) => {
      page.once("open", () => resolve(null)).once("unexpected-response", (_request, response) => resolve(response.statusCode ?? 0)).once("error", () => resolve(0));
    });
    if (refused !== null) return refused;
    page.send(Buffer.from(Int16Array.from({ length: 8_000 }, (_, at) => Math.sin(at / 8) * 9_000).buffer));
    for (let halfSeconds = 0; halfSeconds < 4; halfSeconds += 1) page.send(Buffer.alloc(16_000));
    await expect.poll(() => frames.some(({ type }) => type === "words" || type === "failed"), { timeout: 10_000 }).toBe(true);
    if (frames.at(-1)!.type !== "failed") page.send(JSON.stringify({ type: "finish" }));
    await expect.poll(() => frames.at(-1)!.type, { timeout: 10_000 }).toMatch(/done|failed/);
    return frames.at(-1)!;
  }
  const askedOf = () => { const last = heard.asked.at(-1)!; return { service: last.service as string, model: (last.query as URLSearchParams).get("model") }; };

  beforeAll(async () => { heard = await startDictationStandIn(); });
  beforeEach(newHome);
  afterEach(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    child = null;
    if (home) await removeTempDir(home);
    home = "";
    heard.script.length = 0;
  });
  afterAll(async () => { await heard?.stop(); });

  it("keeps Deepgram on calls and on dictation, with the hearing model that was picked", async () => {
    await startedFrom({ voice: { callService: "deepgram", dictationService: "deepgram", models: { deepgram: { answering: "gpt-5.5", hearing: "nova-2-general" } }, ...SHARED } });
    const { inUse, builtIn, dictation } = await presets();
    expect(inUse).toBe("deepgram");
    expect(builtIn.find(({ id }) => id === "deepgram")!.needs).toEqual([]);
    expect(await voice()).toMatchObject({ callService: "deepgram", dictationHears: { from: "deepgram", model: "nova-2-general" }, dictationThrough: "deepgram", models: { deepgram: { answering: "gpt-5.5" } }, ...SHARED });
    expect(dictation.now).toMatchObject({ hears: { from: "deepgram", model: "nova-2-general" }, name: "Nova-2 General", needs: [] });
    expect(await dictate("The ferry leaves at nine.")).toEqual({ type: "done", text: "The ferry leaves at nine." });
    expect(askedOf()).toEqual({ service: "deepgram", model: "nova-2-general" });
    expect(onDisk()).toMatchObject({ callService: "deepgram", dictationHears: { from: "deepgram", model: "nova-2-general" }, models: { deepgram: { answering: "gpt-5.5" } } });
    expect(onDisk()).not.toHaveProperty("dictationService");
  }, 150_000);

  it("keeps Gemini on calls and Deepgram on dictation", async () => {
    await startedFrom({ voice: { callService: "gemini", dictationService: "deepgram", ...SHARED } });
    const { inUse, builtIn, dictation } = await presets();
    expect(inUse).toBe("gemini");
    expect(builtIn.find(({ id }) => id === "gemini")!.needs).toEqual([]);
    expect(await voice()).toMatchObject({ callService: "gemini", dictationHears: { from: "deepgram" }, dictationThrough: "deepgram", ...SHARED });
    expect(dictation.now).toMatchObject({ hears: { from: "deepgram" }, needs: [] });
    expect(await dictate("Bring the blue folder.")).toEqual({ type: "done", text: "Bring the blue folder." });
    expect(askedOf().service).toBe("deepgram");
  }, 150_000);

  it("keeps the voice on this computer on calls and on dictation", async () => {
    await startedFrom({ voice: { callService: "local", dictationService: "local", ...SHARED } });
    const { inUse, dictation } = await presets();
    expect(inUse).toBe("computer");
    expect(await voice()).toMatchObject({ callService: "local", dictationHears: { from: "local" }, dictationThrough: "local", ...SHARED });
    expect(dictation.now).toMatchObject({ hears: { from: "local" } });
  }, 150_000);

  it("calls and dictates with the models 1.1.0 downloaded, and downloads nothing by itself", async () => {
    const files = await startVoiceFilesStandIn();
    try {
      for (const [file, bytes] of KEPT_BY_1_1_0) {
        const place = join(home, ...WHERE_1_1_0_KEPT_THEM, file);
        mkdirSync(dirname(place), { recursive: true });
        writeFileSync(place, "");
        truncateSync(place, bytes);
      }
      chmodSync(FAKE_CLAUDE, 0o755);
      const functions = join(home, "functions.json");
      const thinkerTriesAFunction = () => writeFileSync(functions, JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }])), thinkerOnlyTalks = () => rmSync(functions);
      const environment = { FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_REPLIES: JSON.stringify(["I am fine. Thank you."]), FAKE_CLAUDE_MCP_TOOLS_FILE: functions, FAKE_CLAUDE_MCP_REPLY: "1" };
      await startedFrom({
        voice: { callService: "local", dictationService: "local", ...SHARED },
        instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment } },
      }, { entry: "testing/server-that-counts-voice-downloads.ts", env: files.env });
      const send = async (method: string, path: string, body: object) => {
        const answer = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        return { status: answer.status, body: await answer.json() as any };
      };
      const { bot } = (await send("POST", "/api/bots", { name: "Nova", greeting: false })).body as { bot: { id: string; threadId: string } };

      const { inUse, builtIn, dictation } = await presets(), parts = await read<VoiceParts>("/api/voice/parts");
      expect(inUse).toBe("computer");
      expect(builtIn.find(({ id }) => id === "computer")).toMatchObject({ needs: [], models: { hears: "Moonshine", speaks: "Kokoro" } });
      expect(dictation.now).toMatchObject({ name: "Moonshine", needs: [] });
      expect([parts.hears, parts.speaks].map(([here]) => [here!.recommended.name, ...here!.models.map(({ name }) => name)])).toEqual([["Moonshine", "TinyASR", "Moonshine", "Peel"], ["Kokoro", "Phonon", "Kokoro", "NeuTTS Mini 1", "Pokka Mini", "Pokka", "Reverb-TTS"]]);
      expect(await voice()).toMatchObject({ speaks: { list: "kokoro" } });
      expect(await read<{ inUse: VoicesInUse }>("/api/voice/presets/in-use/voices")).toMatchObject({ inUse: { list: "kokoro", usual: "af_heart" } });
      expect(await read<CallVoiceOnDevice>(`/api/threads/${bot.threadId}/call-voice`)).toMatchObject({ phase: "ready" });
      expect(await read("/api/voice/local")).toMatchObject({ model: { phase: "ready" }, size: 0 });

      const loudnessOnACall = async () => {
        thinkerTriesAFunction();
        const started = await send("POST", "/api/voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop" });
        expect(started, JSON.stringify(started.body)).toMatchObject({ status: 201 });
        thinkerOnlyTalks();
        const { callId } = started.body.call, page = await joinSound(base, callId);
        let isLoud = true;
        const microphone = setInterval(() => page.socket.send(isLoud ? LOUD : QUIET), FRAME_MS);
        try {
          await new Promise((resolve) => setTimeout(resolve, 600));
          isLoud = false;
          await page.hearsToTheEnd("I am fine.");
          return page.loudest();
        } finally {
          clearInterval(microphone);
          await send("POST", "/api/voice/call/end", { callId });
        }
      };
      expect(await loudnessOnACall()).toBeCloseTo(loudnessOf("af_heart"), 2);
      expect((await send("PATCH", `/api/bots/${bot.id}`, { voices: { kokoro: "am_michael" } })).status).toBe(200);
      expect(await loudnessOnACall()).toBeCloseTo(loudnessOf("am_michael"), 2);
      expect(await dictate("")).toEqual({ type: "done", text: "How are you?" });
      expect(files.asked).toEqual([]);
    } finally {
      await files.stop();
    }
  }, 150_000);
});
