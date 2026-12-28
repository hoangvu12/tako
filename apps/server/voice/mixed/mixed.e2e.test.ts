import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, expect, it, describe } from "vite-plus/test";

import type { Mix } from "../../../../packages/shared/voice-presets.ts";
import type { VoicesInUse } from "../../../../packages/shared/wire.ts";
import { removeTempDir, waitForExit } from "../../testing/cleanup.ts";
import { launchDumps } from "../../testing/launch-dumps.ts";
import { savedMode } from "../../testing/permission-mode.ts";
import { freePortBlock } from "../../testing/ports.ts";
import { OPENAI_MODELS_AT_NO_REAL_ADDRESS, STAND_IN_KEYS } from "../stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { joinSound } from "../stand-in/page.ts";
import { startSpeakingStandIn, type SpeakingStandIn } from "../stand-in/speaking.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("../../testing/fake-claude-cli.ts", import.meta.url));
const FAKE_CODEX = fileURLToPath(new URL("../../testing/fake-codex-on-call.ts", import.meta.url));
const SERVER = fileURLToPath(new URL("../../index.ts", import.meta.url));
const FRAME_MS = 20, TURNS = 10, SLOWEST_ALLOWED_MS = 1_700;
const DELAYS = { lastWords: 150, firstText: 600, firstSound: 200 };
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);
const WEIGHTS = "The Falcon weighs 980 g, the Heron 1,120 g.";
const thinkingWith = (instanceId: string, engine: "claudeAgent" | "codex" = "claudeAgent", model = "claude-haiku-5-5"): Mix => ({ hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId, engine, model } }, speaks: { from: "elevenlabs" } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(process.platform === "win32")("a call through a preset of the person's own", () => {
  let home = "", base = "", output = "", child: ChildProcess, hearing: DictationStandIn, speaking: SpeakingStandIn;
  const at = (name: string) => join(home, name);

  const request = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}/api/${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const thinkersRunning = () => ["voice", "timed"].flatMap((name) => launchDumps(at(name))).map(({ pid }) => pid).filter((pid) => { try { return process.kill(pid, 0); } catch { return false; } });
  const sees = <T>(look: () => T) => expect.poll(look, { timeout: 20_000, interval: 20 });
  const usage = () => readdirSync(at(".tako/usage")).filter((name) => name.endsWith(".jsonl")).flatMap((month) => readFileSync(at(`.tako/usage/${month}`), "utf8").trim().split("\n")).map((row) => JSON.parse(row));
  const spoken = () => speaking.asked.map(({ text }) => text as string).join(" ");
  const whileThinkingItCalls = (tool: string, args: object = {}) => writeFileSync(at("tools.json"), JSON.stringify([{ server: "tako_voice_call", tool, arguments: args }]));

  const use = async (preset: string) => expect((await request("PUT", "voice/presets/in-use", { id: preset })).body.inUse).toBe(preset);
  const newBot = async (): Promise<{ id: string; threadId: string }> => (await request("POST", "bots", {})).body.bot;

  async function callBot(preset: string, called?: { id: string; threadId: string }) {
    whileThinkingItCalls("keep_quiet");
    await use(preset);
    const bot = called ?? await newBot();
    expect((await request("PATCH", `bots/${bot.id}`, { modelSelection: { instanceId: "worker", model: "claude-fake" } })).status).toBe(200);
    const started = await request("POST", "voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop" });
    expect(started, JSON.stringify(started.body)).toMatchObject({ status: 201, body: { call: { status: "live", service: preset === "openai-speaks" ? "openai" : "elevenlabs", presetName: preset }, sound: { kind: "relay", outputRate: 24_000 } } });
    rmSync(at("tools.json"));
    const { callId } = started.body.call, page = await joinSound(base, callId);
    const microphone = { isLoud: false, lastLoud: 0 }, begun = performance.now();
    let frames = 0;
    const sending = setInterval(() => {
      for (; frames * FRAME_MS <= performance.now() - begun; frames += 1) {
        if (microphone.isLoud) microphone.lastLoud = performance.now();
        page.socket.send(microphone.isLoud ? LOUD : QUIET);
      }
    }, 5);
    page.socket.once("close", () => clearInterval(sending));
    const says = async (words: string) => {
      hearing.script.push(words);
      microphone.isLoud = true;
      await sleep(600);
      microphone.isLoud = false;
      return microphone.lastLoud;
    };
    return { bot, callId, page, says, hangUp: () => request("POST", "voice/call/end", { callId }) };
  }

  beforeAll(async () => {
    for (const cli of [FAKE_CLAUDE, FAKE_CODEX]) chmodSync(cli, 0o755);
    [hearing, speaking] = await Promise.all([startDictationStandIn(), startSpeakingStandIn()]);
    speaking.sound = Array.from({ length: 5 }, () => Buffer.alloc(4_800, 1));
    home = mkdtempSync(join(tmpdir(), "tako-mix-"));
    for (const folder of [".tako", "voice", "timed", "codex"]) mkdirSync(at(folder));
    writeFileSync(at("answers.json"), JSON.stringify({ [WEIGHTS]: "The Falcon is the lighter one." }));
    const claude = { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" } };
    writeFileSync(at(".tako/config.json"), JSON.stringify({
      tts: { key: STAND_IN_KEYS.good, deepgramKey: STAND_IN_KEYS.good }, openai: { key: STAND_IN_KEYS.good }, permissions: savedMode("full"), features: { llmThreadTitles: false },
      defaultModelSelection: { instanceId: "voice", model: "claude-sonnet-5" }, defaultModelChosen: true,
      voice: { pause: "eager", presets: [...["voice", "timed"].map((id) => ({ id, name: id, parts: thinkingWith(id) })), { id: "codex", name: "codex", parts: thinkingWith("codex", "codex", "gpt-fake-default") }, { id: "openai-speaks", name: "openai-speaks", parts: { ...thinkingWith("voice"), speaks: { from: "openai" } } }, { id: "unpicked", name: "unpicked", parts: { ...thinkingWith("voice"), thinks: { by: "tako" } } }] },
      instances: {
        ...OPENAI_MODELS_AT_NO_REAL_ADDRESS,
        worker: { ...claude, environment: { FAKE_CLAUDE_REPLIES: JSON.stringify([WEIGHTS]), FAKE_CLAUDE_RELEASE: at("work.done"), FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]) } },
        voice: { ...claude, environment: {
          FAKE_CLAUDE_VERSION: "2.1.257",
          FAKE_CLAUDE_REPLIES: JSON.stringify(["Let me think. It is a long story. It goes on."]), FAKE_CLAUDE_REPLY_STATE: at("replies"), FAKE_CLAUDE_MARKER_REPLIES: at("answers.json"), FAKE_CLAUDE_STREAM_CADENCE: "8:5",
          FAKE_CLAUDE_MCP_TOOLS_FILE: at("tools.json"), FAKE_CLAUDE_MCP_REPLY: "1", FAKE_CLAUDE_DUMP_DIR: at("voice"), FAKE_CLAUDE_LIMITED_FILE: at("limited.json"),
        } },
        codex: { driver: "codex", config: { cli: FAKE_CODEX }, environment: { CODEX_HOME: at("codex"), FAKE_CODEX_MODE: "stream", FAKE_CODEX_COMMAND: "true", FAKE_CODEX_RUN_COMMAND: "1", FAKE_CODEX_MCP_OVERRIDES: "1" } },
        timed: { ...claude, environment: {
          FAKE_CLAUDE_VERSION: "2.1.257",
          FAKE_CLAUDE_REPLIES: JSON.stringify(Array.from({ length: TURNS }, () => ["", "I am fine. Thank you. And you?"])), FAKE_CLAUDE_STREAM_CADENCE: `200:${DELAYS.firstText}`, FAKE_CLAUDE_MCP_TOOLS_FILE: at("tools.json"), FAKE_CLAUDE_MCP_REPLY: "1", FAKE_CLAUDE_DUMP_DIR: at("timed"),
        } },
      },
    }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [SERVER], {
      env: {
        TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", ...(process.env.PATH ? { PATH: process.env.PATH } : {}), HOME: home, USERPROFILE: home,
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1), TAKO_DICTATION_API: hearing.url, ...speaking.env, TAKO_DEV_TRUST_LOCAL_BROWSER: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => { output += chunk; });
    while (!await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false)) {
      if (child.exitCode !== null) throw new Error(`the server stopped:\n${output}`);
      await sleep(150);
    }
  }, 120_000);

  afterEach(async () => {
    const { call } = (await request("GET", "voice/call").catch(() => ({ body: {} }))).body;
    if (call) await request("POST", "voice/call/end", { callId: call.callId });
  });
  afterAll(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    await Promise.all([hearing?.stop(), speaking?.stop()]);
    if (home) await removeTempDir(home);
  });

  it("brings the job to the bot, answers a look-up and takes a correction while the bot works, tells the result, counts its thinking as the bot's usage, and leaves nothing running once hung up", async () => {
    const { bot, callId, page, says, hangUp } = await callBot("voice");
    whileThinkingItCalls("delegate", { request: "Compare the two laptops" });
    await says("compare the two laptops");
    const messages = async () => (await request("GET", `threads/${bot.threadId}/messages`)).body.messages as Array<{ role: string; text?: string; via?: string }>;
    await expect.poll(messages, { timeout: 20_000 }).toContainEqual(expect.objectContaining({ role: "user", text: "Compare the two laptops", via: "call" }));
    await sees(spoken).toContain("under way");

    whileThinkingItCalls("check_on_work");
    await says("is it done yet");
    await sees(spoken).toContain("No result has come back on this call yet.");

    whileThinkingItCalls("delegate", { request: "Weigh the Falcon first" });
    await says("weigh the falcon first");
    await expect.poll(messages, { timeout: 20_000 }).toContainEqual(expect.objectContaining({ role: "user", text: "Weigh the Falcon first", via: "call" }));
    await sees(spoken).toContain("It goes to the work you are already doing.");

    rmSync(at("tools.json"));
    writeFileSync(at("work.done"), "");
    await sees(spoken).toContain("The Falcon is the lighter one.");
    await page.hearsToTheEnd("The Falcon is the lighter one.");
    expect(page.soundBytes()).toBeGreaterThan(0);
    expect((await messages()).map(({ text }) => text)).toContain(WEIGHTS);

    expect(thinkersRunning()).toHaveLength(1);
    expect((await hangUp()).body.call).toMatchObject({ status: "ended", endReason: "hung-up" });
    await sees(() => [thinkersRunning(), hearing.open, speaking.open]).toEqual([[], 0, 0]);
    const ofTheCall = () => usage().filter(({ turnId }) => turnId === callId);
    await sees(() => ofTheCall().length).toBeGreaterThan(1);
    for (const row of ofTheCall()) expect(row).toMatchObject({ botId: bot.id, instanceId: "voice", model: "claude-haiku-5-5", trigger: { kind: "call" } });
  }, 90_000);

  it("thinks with the AI the preset shows when none is picked, not with the called bot's own", async () => {
    const { thinksUnpicked } = (await request("GET", "voice/presets")).body.own.find(({ id }: { id: string }) => id === "unpicked");
    expect(thinksUnpicked).toMatchObject({ instanceId: "voice" });
    const { callId, hangUp } = await callBot("unpicked");
    await hangUp();
    await sees(() => usage().filter(({ turnId }) => turnId === callId)).toMatchObject([{ instanceId: thinksUnpicked.instanceId, model: thinksUnpicked.model }]);
  }, 60_000);

  it("speaks with the voice the bot was given under each preset, also after switching away and back", async () => {
    const bot = await newBot(), OPENAI_CALL_VOICE = "gleam";
    await request("PATCH", `bots/${bot.id}`, { voices: { openai: OPENAI_CALL_VOICE }, voiceSpeed: "1.25" });
    const pick = async (preset: string, name: string) => {
      await use(preset);
      const { list, voices } = (await request("GET", "voice/presets/in-use/voices")).body.inUse as VoicesInUse;
      expect((await request("PATCH", `bots/${bot.id}`, { voices: { [list]: voices.find((voice) => voice.name === name)!.id } })).status).toBe(200);
    };
    await pick("voice", "Adam");
    await pick("openai-speaks", "Cedar");
    for (const [preset, voice] of [["voice", "adam"], ["openai-speaks", "cedar"], ["voice", "adam"]] as const) {
      const before = speaking.asked.length, { says, hangUp } = await callBot(preset, bot);
      await says("tell me a story");
      await sees(() => speaking.asked.length).toBeGreaterThan(before);
      expect(speaking.asked[before]).toMatchObject({ voice, ...(preset === "openai-speaks" ? { speed: 1.25 } : {}) });
      await hangUp();
    }
    const { bots } = (await request("GET", "bots")).body as { bots: Array<{ id: string; voices: object }> };
    expect(bots.find(({ id }) => id === bot.id)!.voices).toEqual({ openai: OPENAI_CALL_VOICE, elevenlabs: "adam", "openai-speaking": "cedar" });
  }, 90_000);

  it("holds a call with Codex as the AI that thinks", async () => {
    const { page, says, hangUp } = await callBot("codex");
    await says("are you there");
    await page.hearsToTheEnd("done from fake codex");
    expect((await hangUp()).body.call).toMatchObject({ status: "ended", endReason: "hung-up" });
  }, 60_000);

  it("goes silent when the person talks over it, and answers what was said instead", async () => {
    const { page, says } = await callBot("voice");
    const told = () => page.of("words").filter(({ who, final }) => who === "bot" && final).length;
    await says("tell me a story");
    await sees(() => page.of("voice").length).toBe(1);
    const { turn } = page.of("voice")[0]!;
    await says("tell me another one");
    await sees(() => page.of("stop")).toContainEqual({ type: "stop", turn });
    await sees(() => page.of("voice").length).toBe(2);
    await sees(told).toBeGreaterThan(1);
  }, 60_000);

  it("ends with the AI's own reason when its plan is used up during the call, and then does not start until it is not", async () => {
    const { bot, page, says } = await callBot("voice");
    writeFileSync(at("limited.json"), JSON.stringify({ status: "rejected", rateLimitType: "seven_day", resetsAt: Math.round(Date.now() / 1000) + 86_400 }));
    await says("are you there");
    await sees(() => page.of("ended")).toMatchObject([{ trouble: "service", failedThinker: { why: "used-up" } }]);
    const again = await request("POST", "voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop" });
    expect(again.body).toMatchObject({ trouble: "service", failedThinker: { why: "used-up" } });
    rmSync(at("limited.json"));
    await (await callBot("voice")).hangUp();
  }, 60_000);

  it("is heard soon after the person has finished, ten times in a row", async () => {
    const { page, says, hangUp } = await callBot("timed");
    hearing.lastWordsAfterMs = DELAYS.lastWords;
    speaking.firstSoundAfterMs = DELAYS.firstSound;
    let heardAt = 0;
    page.socket.on("message", (_sound, isSound) => { if (isSound) heardAt ||= performance.now(); });
    const waits: number[] = [];
    for (let turn = 1; turn <= TURNS; turn += 1) {
      heardAt = 0;
      const finishedAt = await says("how are you");
      await expect.poll(() => heardAt, { timeout: 10_000, interval: 5 }).toBeGreaterThan(0);
      waits.push(Math.round(heardAt - finishedAt));
      await sees(() => page.of("voice-end").length).toBe(turn);
      await sleep(1_800);
    }
    await hangUp();
    const sorted = waits.toSorted((a, b) => a - b);
    console.log(`the voice was heard after ${sorted.join(" ")} ms; middle ${(sorted[4]! + sorted[5]!) / 2}, slowest ${sorted.at(-1)}`);
    expect(sorted.at(-1)).toBeLessThanOrEqual(SLOWEST_ALLOWED_MS);
  }, 90_000);

  it("is over before Tako has quit, with nothing left of it, also while it speaks and the person starts to talk", async () => {
    const { page, says } = await callBot("voice");
    expect(thinkersRunning()).toHaveLength(1);
    await says("tell me a story");
    await sees(page.soundBytes).toBeGreaterThan(0);
    void says("and then");
    await sees(() => hearing.open).toBe(1);
    await waitForExit(child, { signal: "SIGTERM" });
    expect(thinkersRunning()).toEqual([]);
    await sees(() => [hearing.open, speaking.open]).toEqual([0, 0]);
  }, 60_000);
});
