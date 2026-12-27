// POSIX-gated: the fake engine is a shebang script.
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import type { DictationFrame } from "../../../packages/shared/voice-dictation.ts";
import { VOICE_SERVICE_IDS, type ModelChoices, type Voice, type VoiceModels, type VoiceServiceId, type VoiceServiceStatus } from "../../../packages/shared/voice-services.ts";
import { MODEL_FILES } from "../local-voice/models.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { leaveCardsOpen } from "../testing/leave-cards-open.ts";
import { savedMode, setMode } from "../testing/permission-mode.ts";
import { freePortBlock } from "../testing/ports.ts";
import { CONSENT_SETTLE_MS } from "./controller.ts";
import { startDictationStandIn, type DictationStandIn } from "./stand-in/dictation.ts";
import { STAND_IN_KEYS, type StandIn } from "./stand-in/call.ts";
import { startDeepgramStandIn } from "./stand-in/deepgram.ts";
import { addOwnAgent, startElevenLabsStandIn } from "./stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "./stand-in/gemini.ts";
import { startOpenAiStandIn } from "./stand-in/openai.ts";
import { startXaiStandIn } from "./stand-in/xai.ts";
import { joinSound } from "./stand-in/page.ts";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts"), FAKE_ACP = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\na=setup:actpass\r\n";
const { good: key } = STAND_IN_KEYS;
const STEERED_TURN_SETTLES_MS = 2_000, TURN_SETTLES_MS = 1_500, RESULT_ASKED_AGAIN_AND_PLAYED_MS = 7_000, CUT_VOICE_LINGERS_MS = 300, RESULT_HEARD_WITHIN_MS = 5_000;
const COMPARISON = "The Falcon weighs less than the Heron and costs a little more.";
const WRITTEN = "The Falcon weighs 980 g and costs 1,400 in silver. The Heron weighs 1,120 g, costs 1,300 and is not sold in silver.";
const KEY_FACTS = "Only the Falcon comes in silver, and it is the lighter one. The rest is in the chat.";
const SPOKEN_ONLY = "The Falcon is the lighter one.";
const timesHeard = ({ saidAloud }: { saidAloud: readonly string[] }, result: string) => saidAloud.filter((text) => text.includes(result)).length;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SPEEDS: Record<VoiceServiceId, string> = { deepgram: "range", gemini: "words", elevenlabs: "words", openai: "words", xai: "range" };

describe.skipIf(process.platform === "win32")("the voice services on the home server", () => {
  let child: ChildProcess, elevenLabs: Awaited<ReturnType<typeof startElevenLabsStandIn>>, dictation: DictationStandIn;
  let standIns: Record<VoiceServiceId, StandIn>, openAi: Awaited<ReturnType<typeof startOpenAiStandIn>>;
  let home = "", base = "", output = "", trace = "", workIsDone = "", steers = "";

  const request = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json().catch(() => null) as any };
  };
  const chatOf = async (threadId: string) => (await request("GET", `/api/threads/${threadId}/messages`)).body.messages as Array<{ role?: string; text?: string; via?: string; call?: { endReason?: string }; card?: { requestId?: string; answered?: string } }>;
  const openSocket = async (path: string, origin: string) => {
    const socket = new WebSocket(`${base.replace("http", "ws")}${path}`, { origin });
    await new Promise<void>((resolve, reject) => { socket.once("open", resolve).once("error", reject); });
    return socket;
  };

  beforeAll(async () => {
    for (const fake of [FAKE_CLAUDE, FAKE_ACP]) chmodSync(fake, 0o755);
    elevenLabs = await startElevenLabsStandIn();
    dictation = await startDictationStandIn();
    openAi = await startOpenAiStandIn();
    standIns = { deepgram: await startDeepgramStandIn(), gemini: await startGeminiStandIn(), elevenlabs: elevenLabs, openai: openAi, xai: await startXaiStandIn() };
    home = mkdtempSync(join(tmpdir(), "tako-voices-"));
    trace = join(home, "trace.log");
    workIsDone = join(home, "work.done");
    steers = join(home, "steers.jsonl");
    mkdirSync(join(home, ".tako"));
    const routes = join(home, "text-routes.json");
    writeFileSync(routes, JSON.stringify({ "User: what is six times seven": "Say what six times seven is.", "User: only the ones that come in silver": "Only laptops that come in silver." }));
    writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({
      tts: { key }, permissions: savedMode("full"), features: { llmThreadTitles: false },
      instances: { claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_REPLIES: JSON.stringify(["Six times seven is 42."]), FAKE_CLAUDE_TEXT_ROUTES: routes } },
        works: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([COMPARISON]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: workIsDone, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
        } },
        speaks: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([[`aloud: ${SPOKEN_ONLY}`]]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: workIsDone, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
        } },
        writes: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([[WRITTEN, `aloud: ${KEY_FACTS}`]]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: workIsDone, FAKE_CLAUDE_STEERS: steers, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
        } },
        asks: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "permission" }, config: { cli: FAKE_ACP, fullAuto: false } } },
    }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, "..", ".."), stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}), HOME: home, USERPROFILE: home,
        ...Object.assign({}, ...Object.values(standIns).map(({ env }) => env)), TAKO_DICTATION_API: dictation.url, TAKO_VOICE_TRACE: trace, TAKO_VOICE_MODELS_DIR: join(home, "voice"),
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1), TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1",
      },
    });
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => (output += chunk));
    for (const deadline = Date.now() + 90_000; !await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false);) {
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`the server never came up. output:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }, 120_000);

  afterAll(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    await Promise.all([dictation, ...Object.values(standIns ?? {})].map((one) => one?.stop()));
    if (home) await removeTempDir(home);
  });

  it("makes no ElevenLabs agent for a saved key, and holds no call without one", async () => {
    expect((await request("GET", "/api/config")).body.voice.callService).toBeNull();
    expect((await request("PATCH", "/api/voice/settings", { callService: "elevenlabs" })).status).toBe(200);
    const { bot } = (await request("POST", "/api/bots", {})).body;
    expect(await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
    expect(elevenLabs.account.agents.size).toBe(0);
  });

  describe("the voice on this computer", () => {
    afterAll(async () => {
      await request("DELETE", "/api/voice/local");
      await request("PATCH", "/api/voice/settings", { callService: "elevenlabs", language: "auto" });
    });

    const useIt = async (more: object = {}) => (await request("PATCH", "/api/voice/settings", { callService: "local", dictationService: "local", ...more })).body.voice;
    const inUse = async () => (await request("GET", "/api/config")).body.voice;
    const putFilesOfTheRightSize = (files: typeof MODEL_FILES) => {
      for (const { path, bytes } of files.flatMap<{ path: string; bytes: number }>((file) => file.keepFromArchive ?? [file])) {
        const file = join(home, "voice", path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "");
        truncateSync(file, bytes);
      }
    };
    const dictationAnswers = () => new Promise((resolve, reject) => {
      const page = new WebSocket(`${base.replace("http", "ws")}/api/voice/dictation`, { origin: base });
      page.once("error", reject).once("message", (data) => {
        resolve(JSON.parse(String(data)));
        page.close();
      });
    });

    it("holds calls in English or whatever is spoken, and names any other language it is asked for", async () => {
      putFilesOfTheRightSize(MODEL_FILES);
      const { bot } = (await request("POST", "/api/bots", {})).body;
      const start = () => request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" });
      await useIt({ language: "es-MX" });
      expect(await start()).toMatchObject({ status: 502, body: { trouble: "service", language: "es-MX" } });
      await request("PATCH", `/api/bots/${bot.id}`, { voiceLanguage: "en" });
      expect(await start()).toEqual({ status: 200, body: { next: "turns" } });
      await request("PATCH", `/api/bots/${bot.id}`, { voiceLanguage: "auto" });
      await useIt({ language: "auto" });
      expect(await start()).toEqual({ status: 200, body: { next: "turns" } });
    });

    it.each([["removed", "DELETE", "/api/voice/local", MODEL_FILES], ["cancelled half-way", "POST", "/api/voice/local/cancel", MODEL_FILES.slice(-1)]] as const)("is no longer in use once %s", async (_how, method, path, files) => {
      putFilesOfTheRightSize(files);
      expect(await useIt()).toMatchObject({ callService: "local", dictationService: "local" });
      expect((await request(method, path)).body).toMatchObject({ model: { phase: "missing" } });
      expect(await inUse()).toMatchObject({ callService: null, dictationService: null });
    });

    it("says nothing is set up when picked for dictation before it is downloaded", async () => {
      await useIt();
      expect(await dictationAnswers()).toEqual({ type: "failed", why: "nothing-set-up" });
    });

    it.each([["de", { type: "failed", why: "english-only" }], ["es-MX", { type: "failed", why: "english-only" }], ["en", { type: "open" }], ["auto", { type: "open" }]])("answers a dictation in %s with %j", async (language, answer) => {
      putFilesOfTheRightSize(MODEL_FILES);
      await useIt({ language });
      expect(await dictationAnswers()).toEqual(answer);
    });
  });

  it("lists the account's agents, says what a picked one lacks, and lets go of what it made", async () => {
    const ready = addOwnAgent(elevenLabs.account, "Reception"), open = addOwnAgent(elevenLabs.account, "Front door", "private");
    expect((await request("GET", "/api/voice/elevenlabs/agents")).body).toEqual({ agents: [{ id: ready, name: "Reception" }, { id: open, name: "Front door" }] });
    expect((await request("PUT", "/api/voice/elevenlabs/agent", { whose: "own", id: open })).body).toEqual({ agent: null, takoAgent: false, refused: { ok: false, reason: "not-ready", needs: ["private"] } });
    expect((await request("PUT", "/api/voice/elevenlabs/agent", { whose: "own", id: ready })).body).toMatchObject({ agent: { whose: "own", name: "Reception" }, check: { ok: true } });
    await request("PATCH", "/api/voice/settings", { language: "ca" });
    const { bot } = (await request("POST", "/api/bots", {})).body;
    expect(await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 502, body: { trouble: "service", service: "elevenlabs", language: "ca" } });
    await request("PATCH", "/api/voice/settings", { language: "auto" });
    expect((await request("PUT", "/api/voice/elevenlabs/agent", { whose: "someone" })).status).toBe(400);
    expect((await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" })).body).toMatchObject({ agent: { whose: "tako", name: "Tako" }, takoAgent: true });
    expect((await request("DELETE", "/api/voice/elevenlabs/agent")).body).toEqual({ agent: null, takoAgent: true });
    expect((await request("DELETE", "/api/voice/elevenlabs/tako-agent")).body).toEqual({ agent: null, takoAgent: false });
    expect([...elevenLabs.account.agents.keys()]).toEqual([ready, open]);
    expect(JSON.parse(readFileSync(join(home, ".tako", "config.json"), "utf8")).voice).not.toHaveProperty("elevenLabsTako");
  });

  it.each(VOICE_SERVICE_IDS)("gives the page %s's speeds and voices, and has the bot work in a call through it", async (id) => {
    expect((await request("PUT", "/api/config", { tts: { deepgramKey: key, geminiKey: key }, openai: { key }, xai: { key } })).status).toBe(200);
    expect((await request("PATCH", "/api/voice/settings", { callService: id })).status).toBe(200);
    if (id === "elevenlabs") await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" });
    const { services } = (await request("GET", "/api/voice/services")).body as { services: VoiceServiceStatus[] };
    expect(services.find((one) => one.id === id)).toMatchObject({ calls: true, configured: true, speeds: { kind: SPEEDS[id] } });
    const { voices } = (await request("GET", `/api/voice/services/${id}/voices`)).body as { voices: Voice[] };
    expect(voices.length).toBeGreaterThan(1);
    expect(voices.every((voice) => voice.id && voice.name)).toBe(true);

    const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string; threadId: string; name: string } };
    expect((await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-fake" }, voices: { [id]: voices[1]!.id } })).status).toBe(200);
    const direct = id === "openai", start = (more: object = {}) => request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...more });
    if (direct) expect((await start()).body).toEqual({ next: "offer" });
    const opening = standIns[id].nextCall();
    const started = await start(direct ? { offer: OFFER } : {});
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { call: { callId }, sound } = started.body;
    expect(sound).toMatchObject(direct ? { kind: "direct", answer: expect.stringContaining("v=0") } : { kind: "relay", outputRate: 24_000 });
    const page = await openSocket(`/api/voice/call/${callId}/sound`, base);

    const remote = await opening;
    expect(remote.openingInstructions).toContain(`You are ${bot.name}`);
    remote.person("what is six times seven", { delegate: "Six times seven" });
    await remote.learns("42");
    expect(await chatOf(bot.threadId)).toEqual(expect.arrayContaining([expect.objectContaining({ text: direct ? "Say what six times seven is." : "Six times seven", via: "call" }), expect.objectContaining({ text: "Six times seven is 42." })]));
    expect((await request("POST", "/api/voice/call/end", { callId })).status).toBe(200);
    page.close();
    await remote.until(() => remote.closed, 5_000).catch(() => expect(remote.closed).toBe(true));
  }, 60_000);

  describe.each(["deepgram", "gemini", "elevenlabs", "an own agent at ElevenLabs", "openai", "xai"] as const)("stays in step with the bot on a call through %s", (through) => {
    const id: VoiceServiceId = through === "an own agent at ElevenLabs" ? "elevenlabs" : through;
    const canLookUp = id !== "openai" && through !== "an own agent at ElevenLabs";
    let hangUp = async () => {}, own: string | undefined;
    beforeAll(() => { if (through === "an own agent at ElevenLabs") own = addOwnAgent(elevenLabs.account, "Night desk"); });
    afterAll(async () => {
      if (!own) return;
      await request("DELETE", "/api/voice/elevenlabs/agent");
      elevenLabs.account.agents.delete(own);
    });
    afterEach(async () => {
      writeFileSync(workIsDone, "");
      await hangUp();
    });

    const working = async (engine: "works" | "writes" | "speaks" = "works") => {
      rmSync(workIsDone, { force: true });
      await saveKeys();
      await settle({ callService: id });
      if (id === "elevenlabs") await request("PUT", "/api/voice/elevenlabs/agent", own ? { whose: "own", id: own } : { whose: "tako" });
      const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string; threadId: string } };
      await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: engine, model: "claude-fake" } });
      const opening = standIns[id].nextCall();
      const { call: { callId } } = (await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...(id === "openai" ? { offer: OFFER } : {}) })).body;
      const page = await joinSound(base, callId), remote = await opening;
      hangUp = async () => { await request("POST", "/api/voice/call/end", { callId }); page.socket.close(); };
      const isBusy = async () => (await request("GET", "/api/bots")).body.bots.find((one: { id: string }) => one.id === bot.id).busy === true;
      const jobs = async () => (await chatOf(bot.threadId)).filter(({ role }) => role === "user").length;
      remote.person("compare the laptops", { delegate: "Compare the Falcon and the Heron." });
      await expect.poll(isBusy, { timeout: 20_000 }).toBe(true);
      expect(await jobs()).toBe(1);
      const isQuiet = async () => {
        await expect.poll(() => remote.talking, { timeout: 10_000 }).toBe(false);
        await pause(1_500);
      };
      const finishes = async () => {
        writeFileSync(workIsDone, "");
        await expect.poll(async () => (await chatOf(bot.threadId)).some(({ text }) => text === COMPARISON), { timeout: 20_000 }).toBe(true);
      };
      const goesOn = async () => {
        const next = standIns[id].nextCall();
        await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", callId, ...(id === "openai" ? { offer: OFFER } : {}) });
        const again = await joinSound(base, callId);
        hangUp = async () => { await request("POST", "/api/voice/call/end", { callId }); again.socket.close(); };
        return next;
      };
      const transcript = async () => (await request("GET", `/api/voice/call/${callId}/words?threadId=${bot.threadId}`, undefined, { origin: base, "sec-fetch-site": "same-origin" })).body.turns as Array<{ who: string; text: string; notHeard?: true }>;
      const timesOnThePage = (result: string) => [...new Map(page.of("words").filter(({ who }) => who === "bot").map(({ id: turn, text }) => [turn, text])).values()].join(" ").split(result).length - 1;
      return { remote, page, jobs, isQuiet, finishes, goesOn, transcript, timesOnThePage, chat: () => chatOf(bot.threadId), hangUp: () => hangUp() };
    };

    it("knows a result that lands while the person talks, and still has it after it was talked over", async () => {
      const { remote, jobs, isQuiet, finishes } = await working();
      await isQuiet();
      remote.startTalking();
      await finishes();
      await remote.learns("The Falcon weighs less");
      expect(remote.personTalking).toBe(true);
      remote.finishTalking("so which one is it", { say: "The Falcon weighs less, and it costs", seconds: 8 });
      await expect.poll(() => remote.talking, { timeout: 5_000 }).toBe(true);
      await pause(500);
      remote.person("the bot has answered already, don't you see it");
      if (canLookUp) {
        expect(await remote.looksUp("read_chat")).toMatch(/\nYou: The Falcon weighs less than the Heron and costs a little more\.$/);
        expect(await remote.looksUp()).toMatch(/^This chat: not working right now\..*The last result came/s);
      }
      await pause(5_000);
      for (const told of [remote.toldQuietly, remote.askedToSay]) expect(told.filter((text) => text.includes("The Falcon weighs less")).length).toBeLessThanOrEqual(1);
      expect(timesHeard(remote, COMPARISON)).toBe(1);
      expect(await jobs()).toBe(1);
    }, 60_000);

    it.each([["come one by one", "one by one", 1_500, false], ["overlap without a gap and never stop", "overlapping", 0, false], ["overlap and stop as the result lands", "overlapping", 0, true]] as const)("says a result aloud once, within five seconds, when the empty hand-overs of a muted voice %s", async (_when, how, thinksForMs, stopAsItLands) => {
      const { remote, page, isQuiet, finishes, timesOnThePage } = await working();
      await isQuiet();
      remote.thinksForMs = thinksForMs;
      const microphone = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100), voice = remote.keepsHandingOverNothing(how);
      try {
        await pause(2_000);
        expect(timesOnThePage(COMPARISON)).toBe(0);
        if (how === "overlapping") expect(voice.gaps).toBe(0);
        const released = Date.now(), soundBefore = page.soundBytes();
        await finishes();
        if (how === "overlapping") expect(voice.gaps).toBe(0);
        if (stopAsItLands) voice.stop();
        await expect.poll(() => timesOnThePage(COMPARISON), { timeout: RESULT_HEARD_WITHIN_MS }).toBe(1);
        expect(page.firstHeardAt(COMPARISON)! - released).toBeLessThanOrEqual(RESULT_HEARD_WITHIN_MS);
        if (id !== "openai") expect(page.soundBytes()).toBeGreaterThan(soundBefore);
        await pause(5_000);
        expect(timesOnThePage(COMPARISON)).toBe(1);
        expect(timesHeard(remote, COMPARISON)).toBe(1);
      } finally {
        clearInterval(microphone);
        voice.stop();
      }
    }, 60_000);

    it.runIf(id !== "openai")("says a result that has to wait once, and only when the person who talks for four seconds has finished", async () => {
      const { remote, isQuiet, finishes, timesOnThePage } = await working();
      await isQuiet();
      const voice = remote.keepsHandingOverNothing("overlapping");
      await pause(1_000);
      if (id !== "xai") remote.startTalking();
      const landing = finishes();
      await remote.learns("The Falcon weighs less");
      if (id === "xai") remote.startTalking();
      voice.stop();
      await landing;
      await pause(4_000);
      expect(remote.personTalking).toBe(true);
      expect(timesHeard(remote, COMPARISON)).toBe(0);
      remote.finishTalking("and I also want to know what they cost");
      await expect.poll(() => timesOnThePage(COMPARISON), { timeout: 8_000 }).toBe(1);
      await pause(5_000);
      expect(timesHeard(remote, COMPARISON)).toBe(1);
    }, 60_000);

    it.runIf(canLookUp)("says where a running job stands when it is asked about, and gives the bot nothing new", async () => {
      const { remote, jobs, isQuiet } = await working();
      await isQuiet();
      remote.person("is it done yet");
      expect(await remote.looksUp()).toMatch(/^This chat: working.*Last step.*compare.*No result has come back/s);
      await pause(1_500);
      expect(await jobs()).toBe(1);
      expect(remote.askedToSay).toEqual([]);
    }, 40_000);

    it("knows a result at once that lands after three corrections, while the muted voice keeps handing over nothing", async () => {
      const { remote, page, isQuiet, finishes } = await working();
      await isQuiet();
      for (const words of ["only silver ones", "under a kilo", "and with two ports"]) {
        remote.person(words, { delegate: `The laptops: ${words}.` });
        await pause(1_000);
      }
      const muted = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100), voice = remote.keepsHandingOverNothing("overlapping");
      try {
        await pause(3_000);
        expect(remote.askedToSay).toEqual([]);
        await finishes();
        await remote.until(() => remote.knows.some((text) => text.includes("The Falcon weighs less")), STEERED_TURN_SETTLES_MS + 1_000);
        await expect.poll(() => timesHeard(remote, COMPARISON), { timeout: 8_000 }).toBe(1);
        await pause(4_000);
        expect(timesHeard(remote, COMPARISON)).toBe(1);
      } finally {
        clearInterval(muted);
        voice.stop();
      }
    }, 60_000);

    it("gives a result that waited when the line dropped to the next line, once", async () => {
      const { remote, isQuiet, goesOn, transcript } = await working("speaks");
      await isQuiet();
      remote.startTalking();
      writeFileSync(workIsDone, "");
      await remote.learns(SPOKEN_ONLY);
      remote.drop();
      await pause(500);
      const next = await goesOn();
      await next.learns(SPOKEN_ONLY);
      await expect.poll(() => timesHeard(next, SPOKEN_ONLY), { timeout: 10_000 }).toBe(1);
      await pause(3_000);
      expect(timesHeard(next, SPOKEN_ONLY)).toBe(1);
      expect((await transcript()).filter(({ notHeard }) => notHeard)).toEqual([]);
    }, 60_000);

    it.runIf(id !== "openai")("asks once more for a result the voice stayed silent about, and does not take the next sentence for it", async () => {
      const { remote, isQuiet, transcript, hangUp: end } = await working("speaks");
      await isQuiet();
      remote.isQuietWhenNextAskedToSpeak();
      remote.person("hello", { say: "Hello." });
      writeFileSync(workIsDone, "");
      await remote.learns(SPOKEN_ONLY);
      await pause(RESULT_ASKED_AGAIN_AND_PLAYED_MS);
      remote.person("how is the weather", { say: "It is sunny." });
      await isQuiet();
      if (id !== "deepgram") await expect.poll(() => remote.askedToSay.length, { timeout: 10_000 }).toBe(2);
      await isQuiet();
      await pause(3_000);
      await end();
      expect((await transcript()).filter(({ notHeard }) => notHeard)).toEqual([]);
      expect(timesHeard(remote, SPOKEN_ONLY)).toBe(1);
      expect(remote.askedToSay.length).toBeLessThanOrEqual(2);
    }, 60_000);

    it("keeps a result that nobody heard readable in the words of the call", async () => {
      const { remote, isQuiet, transcript, hangUp: end } = await working("speaks");
      await isQuiet();
      remote.startTalking();
      writeFileSync(workIsDone, "");
      await remote.learns(SPOKEN_ONLY);
      await end();
      await expect.poll(async () => (await transcript()).filter(({ notHeard }) => notHeard).map(({ text }) => text), { timeout: 5_000 }).toEqual([SPOKEN_ONLY]);
    }, 60_000);

    it("takes a correction into the running job, writes the full result in the chat and says its key facts", async () => {
      const { remote, jobs, isQuiet, chat } = await working("writes");
      await isQuiet();
      remote.person("only the ones that come in silver", { delegate: "Only laptops that come in silver." });
      await expect.poll(() => existsSync(steers) ? readFileSync(steers, "utf8") : "", { timeout: 20_000 }).toMatch(/silver/);
      if (id === "openai") await remote.learns("nothing new started");
      else expect([...remote.toolAnswers.values()].at(-1)).toMatch(/work you are already doing.*never say that something new started/);
      expect(await jobs()).toBe(2);
      writeFileSync(workIsDone, "");
      await remote.asksToSay(id === "deepgram" || id === "openai" ? KEY_FACTS : "[Report from your own work]");
      await remote.learns(KEY_FACTS);
      await expect.poll(() => timesHeard(remote, KEY_FACTS), { timeout: RESULT_HEARD_WITHIN_MS }).toBe(1);
      expect(remote.knows.join(" ")).not.toContain(WRITTEN);
      expect((await chat()).filter(({ role, text }) => role === "bot" && [WRITTEN, KEY_FACTS].includes(text ?? "")).map(({ text, via }) => [text, via])).toEqual([[WRITTEN, undefined], [KEY_FACTS, "call"]]);
      if (canLookUp) expect(await remote.looksUp("read_chat")).toContain(`You: ${WRITTEN}`);
      rmSync(steers, { force: true });
    }, 60_000);

    it("gives the bot one job at most, says no more than its result and asks nobody to repeat when the voice hands over eight times while the microphone is muted", async () => {
      const { remote, page, jobs, isQuiet, finishes } = await working();
      await isQuiet();
      await finishes();
      await expect.poll(() => timesHeard(remote, COMPARISON), { timeout: RESULT_HEARD_WITHIN_MS }).toBe(1);
      await isQuiet();
      const said = remote.saidAloud.length, answers: string[] = [], muted = setInterval(() => page.socket.send(Buffer.alloc(3_200)), 100);
      try {
        expect(await remote.handsOverNothing()).toContain("Nothing was started");
        for (const wording of ["Compare the laptops.", "Look if the laptops are compared.", "Is the comparison back?", "Check the comparison.", "Ask for the comparison again.", "See which laptop won.", "Find the comparison.", "Read the comparison."]) {
          answers.push(await (id === "openai" ? remote.handsOverNothing() : remote.handsOver(wording)));
          await pause(700);
        }
        await pause(6_000);
      } finally {
        clearInterval(muted);
      }
      expect(answers.filter((answer) => answer.startsWith("Nothing was started")).length).toBeGreaterThanOrEqual(7);
      if (id !== "openai") expect(remote.saidAloud.length - said).toBeLessThanOrEqual(2);
      expect(remote.askedToSay.join(" ")).not.toMatch(/did not (hear|catch|understand)|again/i);
      expect(await jobs()).toBeLessThanOrEqual(2);
    }, 60_000);
  });

  describe("a typed message", () => {
    const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const SEEN = "(a picture that you see)", UNSEEN = "(a picture that you cannot see)";
    const picture = (nth: number) => {
      const bytes = Buffer.concat([Buffer.from(PIXEL, "base64"), Buffer.from([nth])]), folder = join(home, ".tako", "attachments"), path = join(folder, `${randomUUID()}.png`);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path, bytes);
      return { tag: `<attached-image path="${path}" />`, received: { mimeType: "image/png", data: bytes.toString("base64") } };
    };
    let hangUp = async () => {};
    afterEach(() => hangUp());
    const callThrough = async (id: VoiceServiceId) => {
      await saveKeys();
      await settle({ callService: id });
      const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string } };
      await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "claude", model: "claude-fake" } });
      const opening = standIns[id].nextCall();
      const { call: { callId } } = (await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...(id === "openai" ? { offer: OFFER } : {}) })).body;
      const page = await openSocket(`/api/voice/call/${callId}/sound`, base), remote = await opening;
      hangUp = async () => { await request("POST", "/api/voice/call/end", { callId }); page.close(); };
      return {
        remote,
        type: async (text: string) => expect((await request("POST", `/api/bots/${bot.id}/messages`, { text, sendId: randomUUID() })).status).toBeLessThan(300),
      };
    };
    const withAgent = async (answering: string | null, change: (agent: Record<string, any>) => void = () => {}) => {
      await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" });
      await settle({ models: { elevenlabs: { answering } } });
      change([...elevenLabs.account.agents.values()].at(-1)!);
    };

    it.each([["deepgram", 0, 0], ["gemini", 1, 2], ["elevenlabs", 1, 2], ["openai", 0, 0], ["xai", 0, 0]] as const)("brings its pictures to %s as far as that service takes them, at most two, and says how many it cannot see", async (id, ofOne, ofThree) => {
      if (id === "elevenlabs") await withAgent("claude-sonnet-5-5");
      const { remote, type } = await callThrough(id);
      const [first, ...others] = [picture(1), picture(2), picture(3), picture(4)] as const;
      await type(`What is this?\n${first.tag}`);
      const one = await remote.asksToSay("What is this?");
      expect(remote.pictures).toEqual([first.received].slice(0, ofOne));
      expect([one.split(SEEN).length - 1, one.split(UNSEEN).length - 1]).toEqual([ofOne, 1 - ofOne]);
      expect(one).not.toContain("attachments");
      await type(`And these?\n${others.map(({ tag }) => tag).join("\n")}`);
      const three = await remote.asksToSay("And these?");
      expect(remote.pictures.slice(ofOne)).toEqual(others.map(({ received }) => received).slice(0, ofThree));
      expect([three.split(SEEN).length - 1, three.split(UNSEEN).length - 1]).toEqual([ofThree, 3 - ofThree]);
    }, 60_000);

    it.each([["its model takes none", null, undefined], ["the agent takes no files", "claude-sonnet-5-5", (agent: Record<string, any>) => { agent.conversation_config.conversation = { file_input: { enabled: false } }; }]] as const)("tells an ElevenLabs agent that there is a picture when %s", async (_why, answering, change) => {
      await withAgent(answering, change);
      const { remote, type } = await callThrough("elevenlabs");
      await type(`What is this?\n${picture(1).tag}`);
      expect(await remote.asksToSay("What is this?")).toContain(UNSEEN);
      expect(remote.pictures).toEqual([]);
    }, 30_000);

    it.each(VOICE_SERVICE_IDS)("reaches %s up to 40,000 characters", async (id) => {
      if (id === "elevenlabs") await withAgent(null);
      const { remote, type } = await callThrough(id);
      const text = Array.from({ length: 6_000 }, (_, at) => `word${at}`).join(" "), kept = text.slice(0, 40_000).trim();
      await type(text);
      const last = await remote.asksToSay(kept.slice(-60));
      const received = id === "openai" ? [...remote.toldQuietly.filter((part) => part.includes("is typing a long text")), last].map((part) => /"([^"]*)"$/.exec(part)![1]).join(" ") : last;
      expect(/word0 .*/s.exec(received)![0]).toBe(kept);
    }, 60_000);
  });

  const saveKeys = async () => expect((await request("PUT", "/api/config", { tts: { deepgramKey: key, geminiKey: key }, openai: { key }, xai: { key } })).status).toBe(200);
  const modelsAt = async (path: string) => (await request("GET", `/api/voice/services/${path}`)).body as VoiceModels;
  const settle = async (patch: { models?: { [Service in keyof ModelChoices]: object }; words?: string[]; pause?: string; callService?: VoiceServiceId }) => (await request("PATCH", "/api/voice/settings", patch)).body.voice;

  it("lists each service's models with the recommended one first, live or its own, and says what it will use", async () => {
    await saveKeys();
    await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" });
    const recommended = Object.fromEntries(await Promise.all(["deepgram/models/answering", "deepgram/models/hearing", "gemini/models/answering", "elevenlabs/models/answering", "elevenlabs/models/voice", "elevenlabs/models/hearing", "openai/models/answering", "openai/models/hearing", "xai/models/answering"].map(async (path) => {
      const list = await modelsAt(path);
      if (!("models" in list)) throw new Error(`no list at ${path}`);
      expect(list).toMatchObject({ picked: null, inUse: list.recommended });
      expect(list.models[0]!.id).toBe(list.recommended);
      return [path, list.recommended];
    })));
    expect(recommended).toEqual({
      "deepgram/models/answering": "claude-haiku-5-5", "deepgram/models/hearing": "nova-3", "gemini/models/answering": "gemini-live-1",
      "elevenlabs/models/answering": "glm-52", "elevenlabs/models/voice": "eleven_v4_turbo", "elevenlabs/models/hearing": "scribe_v2_realtime",
      "openai/models/answering": "gpt-live-1.2", "openai/models/hearing": "gpt-live-transcribe", "xai/models/answering": "grok-voice-latest",
    });
    expect(await modelsAt("gemini/models/answering")).toMatchObject({ models: [{ id: "gemini-live-1", name: "Gemini Live 1" }, { id: "gemini-4-live", name: "Gemini 4 Live" }, { id: "gemini-9-live-new", name: "Gemini 9 Live New" }] });
    expect(await modelsAt("deepgram/models/hearing")).toMatchObject({ models: [{ id: "nova-3", name: "Nova-3" }, { id: "nova-3-medical", name: "Nova-3 Medical" }, { id: "nova-2-general", name: "Nova-2 General" }] });
    expect(await modelsAt("deepgram/models/answering")).toMatchObject({ models: [
      { id: "claude-haiku-5-5", price: { group: "Standard", usdPerMinute: 0.075 } }, { id: "gpt-6-luna", name: "GPT-6 Luna", price: { group: "Standard", usdPerMinute: 0.075 } },
      { id: "gpt-5.5", name: "GPT-5.5", price: { group: "Advanced", usdPerMinute: 0.163 } }, { id: "gpt-9-new", name: "GPT-9 New" }, { id: "nvidia/nemotron-3.5-lightning-30b-a3b" },
    ] });
    expect(await modelsAt("elevenlabs/models/answering")).toMatchObject({ models: [{ id: "glm-52", name: "GLM 5.2" }, { id: "gpt-5.5", name: "GPT-5.5" }, { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" }] });
    for (const path of ["gemini/models/hearing", "deepgram/models/voice", "groq/models/hearing", "nobody/models/answering"]) expect((await request("GET", `/api/voice/services/${path}`)).status, path).toBe(404);
  });

  it("keeps a pick beside the others, says when its service dropped it, and goes back to the recommended one when asked", async () => {
    await saveKeys();
    expect((await settle({ models: { deepgram: { hearing: "nova-2-general" }, elevenlabs: { voice: "eleven_v3_conversational" } } })).models).toEqual({ deepgram: { hearing: "nova-2-general" }, elevenlabs: { voice: "eleven_v3_conversational" } });
    expect(await modelsAt("deepgram/models/hearing")).toMatchObject({ picked: "nova-2-general", inUse: "nova-2-general" });
    expect(await modelsAt("deepgram/models/hearing")).not.toHaveProperty("dropped");
    dictation.deepgramListsModels = false;
    expect(await modelsAt("deepgram/models/hearing")).toEqual({ trouble: "service", recommended: "nova-3", picked: "nova-2-general", inUse: "nova-2-general", models: [{ id: "nova-3", name: "Nova-3" }, { id: "nova-2-general", name: "Nova-2 General" }] });
    dictation.deepgramListsModels = true;
    await settle({ models: { deepgram: { hearing: "nova-1-last-year" } } });
    expect(await modelsAt("deepgram/models/hearing")).toMatchObject({ dropped: true, picked: "nova-1-last-year", inUse: "nova-3" });
    expect((await settle({ models: { deepgram: { hearing: null } } })).models).toEqual({ elevenlabs: { voice: "eleven_v3_conversational" } });
    expect((await settle({ models: { elevenlabs: { voice: null } } })).models).toEqual({});
    expect((await request("PATCH", "/api/voice/settings", { models: { nobody: { voice: "a" } } })).status).toBe(400);
    await request("PUT", "/api/config", { tts: { geminiKey: "a-wrong-key" } });
    expect(await modelsAt("gemini/models/answering")).toMatchObject({ trouble: "key", recommended: "gemini-live-1" });
    await request("PUT", "/api/config", { tts: { geminiKey: key } });
  });

  it("saves each word to know once, at its first place, and no more or longer ones than the limits", async () => {
    expect((await settle({ words: ["Tako", "Nguyễn", "tako", " Tako ", "NGUYỄN", "Hà Nội"] })).words).toEqual(["Tako", "Nguyễn", "Hà Nội"]);
    const most = Array.from({ length: 100 }, (_, at) => `word ${at}`), longest = "a".repeat(50);
    expect((await settle({ words: [...most, "WORD 0"] })).words).toEqual(most);
    for (const words of [[...most, "one more"], [`${longest}a`]]) expect((await request("PATCH", "/api/voice/settings", { words })).status).toBe(400);
    expect((await request("GET", "/api/config")).body.voice.words).toEqual(most);
    expect((await settle({ words: [longest] })).words).toEqual([longest]);
    await settle({ words: [] });
  });

  it("says that the models belong to an ElevenLabs agent of the person's own, and where the shared settings act", async () => {
    await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" });
    const statusOf = async (id: string) => ((await request("GET", "/api/voice/services")).body.services as VoiceServiceStatus[]).find((one) => one.id === id)!;
    expect(await statusOf("elevenlabs")).toMatchObject({ models: ["answering", "voice", "hearing"], acts: { pause: true, wordsInCalls: true, wordsInDictation: true } });
    expect(await statusOf("xai")).toMatchObject({ models: ["answering"], acts: { pause: false, wordsInCalls: true, wordsInDictation: false } });
    expect(await statusOf("groq")).toMatchObject({ models: [], acts: { pause: false, wordsInCalls: false, wordsInDictation: true } });
    const own = addOwnAgent(elevenLabs.account, "Front desk");
    await request("PUT", "/api/voice/elevenlabs/agent", { whose: "own", id: own });
    for (const use of ["answering", "voice"]) expect(await modelsAt(`elevenlabs/models/${use}`)).toEqual({ setInAgent: { id: own, name: "Front desk" } });
    expect(await modelsAt("elevenlabs/models/hearing")).toMatchObject({ recommended: "scribe_v2_realtime" });
    expect(await statusOf("elevenlabs")).toMatchObject({ acts: { pause: false, wordsInCalls: false, wordsInDictation: true } });
    await request("PUT", "/api/voice/elevenlabs/agent", { whose: "tako" });
  });

  it("holds the next call, and one that goes on, with the picked model, the pause and the words, and names a model the service refuses", async () => {
    await saveKeys();
    const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string } }, start = (running: { callId?: string } = {}) => request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...running });
    expect(await settle({ callService: "gemini", pause: "eager", words: ["Nguyễn"], models: { gemini: { answering: "gemini-4-live" } } })).toMatchObject({ pause: "eager", words: ["Nguyễn"], models: { gemini: { answering: "gemini-4-live" } } });
    const opening = standIns.gemini.nextCall(), { body: { call: { callId } } } = await start();
    const [{ setup }] = (await opening).received as [{ setup: Record<string, any> }];
    expect([setup.model, setup.inputAudioTranscription.customVocabulary, setup.realtimeInputConfig?.automaticActivityDetection.silenceDurationMs]).toEqual(["models/gemini-4-live", ["Nguyễn"], 500]);

    await settle({ pause: "patient", words: ["Tako"], models: { gemini: { answering: null } } });
    const goingOn = standIns.gemini.nextCall();
    expect(await start({ callId })).toMatchObject({ body: { call: { callId, status: "live" } } });
    const [{ setup: later }] = (await goingOn).received as [{ setup: Record<string, any> }];
    expect([later.model, later.inputAudioTranscription.customVocabulary, later.realtimeInputConfig?.automaticActivityDetection.silenceDurationMs]).toEqual(["models/gemini-live-1", ["Tako"], 1200]);

    await settle({ models: { gemini: { answering: "gemini-4-live" } } });
    standIns.gemini.listedButRefused.add("gemini-4-live");
    expect(await start({ callId })).toMatchObject({ status: 502, body: { trouble: "service", service: "gemini", refusedModel: { service: "gemini", use: "answering", id: "gemini-4-live", name: "Gemini 4 Live" } } });
    expect(await settle({ pause: "normal", words: [], models: { gemini: { answering: null } } })).toMatchObject({ pause: "normal", words: [], models: {} });
  }, 30_000);

  it("OpenAI's own spoken yes approves nothing, and the person's no is what counts", async () => {
    leaveCardsOpen();
    expect((await request("PUT", "/api/config", { openai: { key } })).status).toBe(200);
    expect((await request("PATCH", "/api/voice/settings", { callService: "openai" })).status).toBe(200);
    const { bot } = (await request("POST", "/api/bots", {})).body as { bot: { id: string; threadId: string } };
    expect((await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId: "asks", model: "fake-model" } })).status).toBe(200);
    await setMode(base, "supervised");
    const opening = openAi.nextCall();
    const { call: { callId } } = (await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", offer: OFFER })).body;
    const remote = await opening;
    const answered = async () => (await chatOf(bot.threadId)).find(({ card }) => card?.requestId)?.card?.answered;
    remote.person("run the check", { delegate: "Run the check" });
    await remote.asksToSay("need the user's permission");
    await expect.poll(() => remote.talking).toBe(false);
    remote.say("It wants to run a check. Shall it go on and run that now, yes or no?");
    await pause(200);
    remote.echo("It wants");
    await pause(CUT_VOICE_LINGERS_MS + 50);
    remote.echo(" yes");
    await pause(TURN_SETTLES_MS + CONSENT_SETTLE_MS + 1_000);
    expect(await answered()).toBeUndefined();
    remote.person("no");
    await expect.poll(answered, { timeout: 15_000 }).toBe("deny");
    await request("POST", "/api/voice/call/end", { callId });
    await setMode(base, "full");
  }, 60_000);

  it("takes dictation from the phone app's page with its own session, and from no page without one", async () => {
    expect((await request("PUT", "/api/config", { tts: { deepgramKey: key } })).status).toBe(200);
    expect((await request("PATCH", "/api/voice/settings", { dictationService: "deepgram" })).status).toBe(200);
    const { payload } = (await request("POST", "/api/mobile/pairing", { companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] })).body;
    const { token } = (await request("POST", "/api/mobile/redeem", { secret: payload.grant.secret, attemptId: "dictation-e2e-1", device: { name: "A phone", platform: "ios" } })).body as { token: string };
    const app = "capacitor://localhost";
    await expect(openSocket("/api/voice/dictation", app)).rejects.toThrow(/40[13]/);

    dictation.script.push("Remember the zebra.");
    const page = await openSocket(`/api/voice/dictation?access_token=${token}`, app), frames: DictationFrame[] = [];
    page.on("message", (data) => frames.push(JSON.parse(String(data)) as DictationFrame));
    page.send(Buffer.from(Int16Array.from({ length: 8_000 }, (_, at) => Math.sin(at / 8) * 9_000).buffer));
    page.send(Buffer.alloc(16_000));
    await expect.poll(() => frames.at(-1), { timeout: 10_000 }).toEqual({ type: "words", settled: "Remember the zebra.", loose: "" });
    page.send(JSON.stringify({ type: "finish" }));
    await expect.poll(() => frames.at(-1), { timeout: 10_000 }).toEqual({ type: "done", text: "Remember the zebra." });
    expect(output).not.toContain(token);
  }, 30_000);

  it("lets no key and nothing that was said into the log or the list of messages", () => {
    const traced = readFileSync(trace, "utf8");
    expect(traced).toMatch(/in session\.delegation\.created/);
    for (const text of [output, traced]) {
      expect(text).not.toContain(key);
      expect(text).not.toMatch(/times seven|zebra|signed|token=/i);
    }
  });
});
