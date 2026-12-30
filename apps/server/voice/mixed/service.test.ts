import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import type { CallFrame } from "../../../../packages/shared/voice-call.ts";
import type { Mix, PresetParts } from "../../../../packages/shared/voice-presets.ts";
import type { LocalModelState } from "../../../../packages/shared/voice-services.ts";
import type { AppConfig } from "../../config.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import { ClaudeDriver } from "../../drivers/claude.ts";
import type { RequestAuth } from "../../request-auth.ts";
import type { Message, StoreChange } from "../../store.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { launchDumps } from "../../testing/launch-dumps.ts";
import { serveSessionRoutes } from "../../testing/session-routes.ts";
import type { CallActivity, CallDeps } from "../call-deps.ts";
import { CallController } from "../controller.ts";
import { createDictationServices } from "../dictation/registry.ts";
import { callMixOf, callSettingsFor, isSetUp, serviceKey } from "../settings.ts";
import { createSpeakingServices } from "../speaking/registry.ts";
import { STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { voiceOnThisComputerStandIn } from "../stand-in/parts.ts";
import type { VoiceHere } from "../presets/models-here.ts";
import { BYTES_OF, voiceHereStandIn } from "../stand-in/voice-here.ts";
import { startSpeakingStandIn, type SpeakingStandIn } from "../stand-in/speaking.ts";
import { createThinkers } from "../thinking/thinkers.ts";
import { createMixedCalls } from "./service.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("../../testing/fake-claude-cli.ts", import.meta.url));
const owner: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };
const PIECE_MS = 100;
const MODELS = { default: "claude-opus-5-6", options: [{ id: "claude-opus-5-6", label: "Opus" }, { id: "claude-haiku-5-5", label: "Haiku", fastMode: true as const }] };
const MINE: Mix = { hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5", effort: "low" } }, speaks: { from: "elevenlabs" } };

let home: string, hearing: DictationStandIn, speaking: SpeakingStandIn, closeRoutes: () => Promise<void>;
const calls: CallController[] = [];
beforeAll(async () => {
  chmodSync(FAKE_CLAUDE, 0o755);
  closeRoutes = await serveSessionRoutes();
});
afterAll(() => closeRoutes());
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "tako-mix-"));
  [hearing, speaking] = await Promise.all([startDictationStandIn(), startSpeakingStandIn()]);
  speaking.sound = Array.from({ length: 5 }, () => Buffer.alloc(4_800, 1));
});
afterEach(async () => {
  for (const controller of calls.splice(0)) await controller.shutdown();
  expect(running()).toEqual([]);
  await Promise.all([hearing.stop(), speaking.stop()]);
  await removeTempDir(home);
});

const isAlive = (pid: number) => { try { return process.kill(pid, 0); } catch { return false; } };
const running = () => launchDumps(home).map(({ pid }) => pid).filter(isAlive);

const NOTHING_HERE = voiceHereStandIn(), SPEAKING_MODEL_HERE = voiceHereStandIn({ states: { kokoro: { phase: "ready" } } });
const speakingModel = (state: LocalModelState, programBytesLeft = BYTES_OF.program) => voiceHereStandIn({ states: { kokoro: state }, programBytesLeft });

async function through(parts: PresetParts, { replies = [] as string[], keys = { tts: { key: STAND_IN_KEYS.good as string, deepgramKey: STAND_IN_KEYS.good as string } } as Partial<AppConfig>, authenticated = true, here = NOTHING_HERE, names = [] as string[], language = "auto", words = [] as string[], alsoHere = [] as SelectableInstance[] } = {}) {
  const onThisComputer = voiceOnThisComputerStandIn();
  const cfg: AppConfig = {
    ...keys, voice: { words, ownServerUrl: `${hearing.url}/own`, ownServerKey: STAND_IN_KEYS.good, callPreset: "mine", presets: [{ id: "mine", name: "Mine", parts }] },
    instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE }, environment: {
      FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_DUMP_DIR: home, FAKE_CLAUDE_REPLIES: JSON.stringify(replies), FAKE_CLAUDE_REPLY_STATE: join(home, "replies"), FAKE_CLAUDE_STREAM_CADENCE: "8:5",
      FAKE_CLAUDE_MCP_TOOLS_FILE: join(home, "tools.json"), FAKE_CLAUDE_MCP_REPLY: "1", FAKE_CLAUDE_PROMPTS: join(home, "prompts"),
    } } },
  };
  const engines: SelectableInstance[] = [{ instanceId: "claude", driverKind: "claudeAgent", snapshot: { state: "available", authenticated }, models: MODELS, capabilities: { effortLevels: ["low", "medium", "high"] } }, ...alsoHere];
  const mixed = createMixedCalls({
    dictation: createDictationServices({ ownServer: () => ({ url: cfg.voice!.ownServerUrl!, model: "", key: serviceKey(cfg, "own-server") }), env: { TAKO_DICTATION_API: hearing.url }, hearing: { engine: { transcribe: async () => "" }, peel: { transcribe: async () => "" } } }),
    speaking: createSpeakingServices(speaking.env, { kokoro: onThisComputer.engine, shelf: onThisComputer.shelf, usedWithoutPick: () => "kokoro" }),
    key: (id) => serviceKey(cfg, id), keyIsAway: () => false, isSetUp: (id) => isSetUp(cfg, id), language: () => language, computer: () => "Workshop PC",
    bundle: () => here,
    engines: async () => engines, modelWithoutPick: async () => ({ instanceId: "claude", model: "claude-haiku-5-5" }),
    thinkers: createThinkers({ instance: () => null, configs: () => cfg.instances!, drivers: [ClaudeDriver], file: join(home, "call-models.json") }), usageOf: () => () => () => {},
  });
  const listeners = new Set<(change: StoreChange) => void>(), sent: string[] = [], frames: CallFrame[] = [];
  let activity: CallActivity = "idle";
  const service: CallDeps["service"] = (botId) => mixed(botId, callMixOf(cfg)!);
  const controller = new CallController({
    store: { onChange: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } },
    send: async ({ text }) => ({ kind: "started", messageId: `m${sent.push(text)}` }), respond: async () => ({ ok: true }),
    queued: () => false, hasMovedAway: () => false, waitsForAnotherBot: () => false, signedIn: () => true, personKey: () => undefined, activity: () => activity, broadcast: () => {}, service,
    settings: () => ({ readTypedReplies: true, idleMinutes: 5 }), voice: (_bot, { id }) => ({ voice: "", speed: 1, language: "auto", ...callSettingsFor(cfg, id, names), pause: "eager" }),
    opening: () => ({ instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [], likely: ["en"] }), language: () => "en", lookUp: async ({ name }, { soFar }) => `${name}: ${soFar}`, speakable: (text) => [text],
    gist: async (_bot, answer) => answer, writeTask: async () => null, ownWorkMeant: () => false, otherBots: () => [], stopBot: async () => false, callEnded: () => {}, words: { put: () => {} }, recordCall: () => {}, log: () => {},
  });
  calls.push(controller);
  const emit = (change: StoreChange) => { for (const listener of listeners) listener(change); };
  const whileThinkingItCalls = (tool: string, args: object = {}) => writeFileSync(join(home, "tools.json"), JSON.stringify([{ server: "tako_voice_call", tool, arguments: args }]));
  const start = async () => {
    whileThinkingItCalls("keep_quiet");
    try { return await controller.start({ auth: owner, botId: "b1", botName: "Ada", threadId: "t1", client: "desktop" }); } finally { rmSync(join(home, "tools.json")); }
  };
  const join_ = () => controller.soundOf(controller.current()!.callId, owner)!({ tell: (frame) => { frames.push(frame); }, sound: () => {}, close: () => {} });
  const microphone = (call: ReturnType<typeof join_>, level: number, ms: number) => {
    for (let at = 0; at < ms; at += PIECE_MS) call.sound(new Uint8Array(Int16Array.from({ length: PIECE_MS * 16 }, (_, n) => Math.sin(n / 8) * level).buffer));
  };
  return {
    cfg, controller, service, sent, start, join: join_, onThisComputer,
    says: (call: ReturnType<typeof join_>, words: string) => { hearing.script.push(words); microphone(call, 9_000, 600); microphone(call, 0, 600); },
    calls: whileThinkingItCalls,
    callsNothing: () => rmSync(join(home, "tools.json")),
    botAnswers: (text: string) => {
      activity = "working";
      emit({ type: "bot", botId: "b1" });
      emit({ type: "message", threadId: "t1", message: { id: "a1", role: "bot", kind: "text", text, requestMessageId: "m1", turnTerminal: true, at: Date.now() } as Message });
      activity = "idle";
      emit({ type: "bot", botId: "b1" });
    },
    spoken: () => speaking.asked.map(({ text }) => text as string).join(" "),
    sees: <T>(look: () => T) => expect.poll(look, { timeout: 15_000, interval: 20 }),
  };
}

describe.skipIf(process.platform === "win32")("a call through a preset of the person's own", () => {
  it("thinks with the picked model at the picked level", async () => {
    const t = await through(MINE);
    await t.start();
    const [{ argv }] = launchDumps(home) as unknown as [{ argv: string[] }];
    expect(argv[argv.indexOf("--model") + 1]).toBe("claude-haiku-5-5");
    expect(argv[argv.indexOf("--effort") + 1]).toBe("low");
  }, 60_000);

  it("thinks at the lowest level the engine has when none was picked", async () => {
    const t = await through({ ...MINE, thinks: { by: "tako" } });
    await t.start();
    const [{ argv }] = launchDumps(home) as unknown as [{ argv: string[] }];
    expect(argv[argv.indexOf("--effort") + 1]).toBe("low");
  }, 60_000);

  it.each([["the names of the person and their bots, and their own words", ["Falcon"], ["Falcon", "Sam", "Ada"]], ["no names where they cost extra and the person wrote no words", [], []]])("tells the hearing service what dictation tells it: %s", async (_what, words, told) => {
    const t = await through(MINE, { names: ["Sam", "Ada"], words });
    await t.start();
    t.says(t.join(), "how are you");
    await t.sees(() => hearing.asked.length).toBeGreaterThan(0);
    expect(hearing.asked.at(-1)!.query.getAll("keyterm")).toEqual(told);
  }, 60_000);

  it.each([["on for a model that has it", "claude-haiku-5-5", true], ["not asked of a model without it", "claude-opus-5-6", false]])("thinks in fast mode when it was picked: %s", async (_what, model, isFast) => {
    const t = await through({ ...MINE, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model, fastMode: true } } });
    await t.start();
    const [{ settings }] = launchDumps(home) as unknown as [{ settings: { fastMode?: true } }];
    expect(settings.fastMode === true).toBe(isFast);
  }, 60_000);

  it("keeps the own speech server's address and key it began with when both are changed during the call", async () => {
    const t = await through({ ...MINE, hears: { from: "own-server" } }, { replies: ["Very well."], keys: { tts: { key: STAND_IN_KEYS.good } } });
    await t.start();
    const other = await startDictationStandIn();
    try {
      Object.assign(t.cfg.voice!, { ownServerUrl: `${other.url}/own`, ownServerKey: STAND_IN_KEYS.empty });
      t.says(t.join(), "how are you");
      await t.sees(t.spoken).toBe("Very well.");
      expect(hearing.script).toEqual([]);
      expect(other.asked).toEqual([]);
    } finally {
      await other.stop();
    }
  }, 60_000);

  it("goes on with a held call, and answers on a new line", async () => {
    const t = await through(MINE, { replies: ["Very well."] });
    const first = await t.start();
    const { callId } = (first as Extract<typeof first, { call: unknown }>).call;
    t.join().pause();
    expect(await t.start()).toMatchObject({ call: { callId, status: "live" } });
    t.says(t.join(), "how are you");
    await t.sees(t.spoken).toBe("Very well.");
  }, 60_000);

  it.each([
    ["the hearing key is missing", { tts: { key: STAND_IN_KEYS.good } }, { trouble: "nothing-set-up", need: { kind: "key", service: "deepgram" } }],
    ["the speaking key is missing", { tts: { deepgramKey: STAND_IN_KEYS.good } }, { trouble: "nothing-set-up", need: { kind: "key", service: "elevenlabs" } }],
  ])("says what is missing when %s", async (_what, keys, answer) => {
    expect((await through(MINE, { keys })).service("b1")).toEqual(answer);
  });

  it("speaks with the voice on this computer once its model is here", async () => {
    const t = await through({ ...MINE, speaks: { from: "local" } }, { replies: ["Very well."], here: SPEAKING_MODEL_HERE });
    expect(await t.start()).toMatchObject({ call: { status: "live" } });
    t.says(t.join(), "how are you");
    await t.sees(() => t.onThisComputer.said).toEqual(["Very well."]);
    expect(speaking.asked).toEqual([]);
  }, 60_000);

  it("takes a call in a language the voice on this computer knows, and refuses one it does not", async () => {
    const [kokoro] = SPEAKING_MODEL_HERE.speak, here = { ...SPEAKING_MODEL_HERE, speak: [{ ...kokoro!, languages: ["en", "es"] }] };
    const parts: PresetParts = { ...MINE, speaks: { from: "local" } };
    expect((await through(parts, { here, language: "es-MX" })).service("b1")).toHaveProperty("service");
    expect((await through(parts, { here, language: "vi" })).service("b1")).toEqual({ trouble: "service", language: "vi" });
  });

  it.each<[string, VoiceHere, object]>([
    ["not downloaded", NOTHING_HERE, { kind: "download", model: "kokoro" }],
    ["half downloaded", speakingModel({ phase: "unfinished", received: 50_000_000 }), { kind: "download", model: "kokoro" }],
    ["downloading", speakingModel({ phase: "downloading", received: 50_000_000 }), { kind: "download", model: "kokoro", isRunning: true }],
    ["here but for the program it runs on", speakingModel({ phase: "unfinished", received: BYTES_OF.kokoro }), { kind: "download", model: "program" }],
  ])("asks for the download when the preset speaks on this computer and its model is %s", async (_state, here, need) => {
    expect((await through({ ...MINE, speaks: { from: "local" } }, { here })).service("b1")).toMatchObject({ trouble: "nothing-set-up", need, device: "Workshop PC" });
  });

  it("asks for the download when the preset hears on this computer and the model is not here", async () => {
    expect((await through({ ...MINE, hears: { from: "local" } })).service("b1")).toMatchObject({ trouble: "nothing-set-up", need: { kind: "download", model: "moonshine" }, device: "Workshop PC" });
  });

  it("asks, on the preset of this computer, for the download of what is not here", async () => {
    const t = await through(MINE, { here: SPEAKING_MODEL_HERE });
    Object.assign(t.cfg.voice!, { callPreset: "computer" });
    expect(t.service("b1")).toMatchObject({ need: { kind: "download", model: "moonshine" }, device: "Workshop PC" });
  });

  it.each([
    ["hearing", { tts: { key: STAND_IN_KEYS.good, deepgramKey: "a-wrong-key" } }, { service: "elevenlabs", details: { failedService: "deepgram" } }],
    ["speaking", { tts: { key: "a-wrong-key", deepgramKey: STAND_IN_KEYS.good } }, { service: "elevenlabs", details: {} }],
  ])("does not start on a wrong %s key, names whose it is, and leaves nothing running", async (_part, keys, names) => {
    const t = await through(MINE, { keys });
    await expect(t.start()).rejects.toMatchObject({ trouble: "key", ...names });
    expect(t.controller.current()).toBeNull();
    expect(running()).toEqual([]);
    await t.sees(() => hearing.open).toBe(0);
  }, 60_000);

  it("does not start while no AI is signed in to think", async () => {
    const t = await through(MINE, { authenticated: false });
    await expect(t.start()).rejects.toMatchObject({ trouble: "service", details: { need: { kind: "engine", why: "none-signed-in" } } });
    expect(launchDumps(home)).toEqual([]);
  }, 60_000);

  it.each([
    ["is signed out", [{ state: "available", authenticated: false }], "sign-in"],
    ["has no app here", [{ state: "unavailable" }], "setup"],
    ["was never added here", [], "setup"],
  ] as const)("names the picked AI and what it lacks when only that one can't think: it %s", async (_state, snapshots, lacks) => {
    const codex = { instanceId: "codex", engine: "codex" };
    const t = await through({ ...MINE, thinks: { by: "tako", pick: { ...codex, model: "gpt-usual" } } },
      { alsoHere: snapshots.map((snapshot) => ({ instanceId: "codex", driverKind: "codex", snapshot, models: { default: "gpt-usual", options: [] } })) });
    await expect(t.start()).rejects.toMatchObject({ trouble: "service", details: { need: { kind: "engine", why: "ai-not-ready", notReady: { ...codex, lacks } } } });
    expect(launchDumps(home)).toEqual([]);
  }, 60_000);
});
