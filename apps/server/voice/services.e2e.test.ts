// POSIX-gated: the fake engine is a shebang script.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { WebSocket } from "ws";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import type { DictationFrame } from "../../../packages/shared/voice-dictation.ts";
import type { VoicePresets } from "../../../packages/shared/voice-presets.ts";
import { VOICE_SERVICE_IDS, type Voice, type VoiceModels, type VoiceServiceId, type VoiceServiceStatus } from "../../../packages/shared/voice-services.ts";
import { MODEL_FILES, type ModelFile } from "../local-voice/models.ts";
import { LOCAL_MODELS, MOONSHINE } from "../local-voice/shelf.ts";
import { leaveCardsOpen } from "../testing/leave-cards-open.ts";
import { setMode } from "../testing/permission-mode.ts";
import { CONSENT_SETTLE_MS } from "./controller.ts";
import { addOwnAgent } from "./stand-in/elevenlabs.ts";
import { CUT_VOICE_LINGERS_MS, OFFER, SPEEDS, TURN_SETTLES_MS, key, pause, startHomeServer, type HomeServer } from "./testing/home-server.ts";

let base: HomeServer["base"], chatOf: HomeServer["chatOf"], dictation: HomeServer["dictation"], elevenLabs: HomeServer["elevenLabs"], home: HomeServer["home"], openAi: HomeServer["openAi"], openSocket: HomeServer["openSocket"], output: HomeServer["output"], request: HomeServer["request"], saveKeys: HomeServer["saveKeys"], settle: HomeServer["settle"], standIns: HomeServer["standIns"], trace: HomeServer["trace"], stop: HomeServer["stop"] | undefined;

describe.skipIf(process.platform === "win32")("the voice services on the home server", () => {
  beforeAll(async () => {
    ({ base, chatOf, dictation, elevenLabs, home, openAi, openSocket, output, request, saveKeys, settle, standIns, trace, stop } = await startHomeServer());
  }, 120_000);
  afterAll(() => stop?.());

  it("makes no ElevenLabs agent for a saved key, and holds no call without one", async () => {
    expect((await request("GET", "/api/config")).body.voice.callService).toBeNull();
    expect((await request("PATCH", "/api/voice/settings", { callService: "elevenlabs" })).status).toBe(200);
    const { bot } = (await request("POST", "/api/bots", {})).body;
    expect(await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
    expect(elevenLabs.account.agents.size).toBe(0);
  });

  it("names the service in use whose key is not there when a call is started", async () => {
    expect((await request("PATCH", "/api/voice/settings", { callService: "gemini" })).status).toBe(200);
    const { bot } = (await request("POST", "/api/bots", {})).body;
    expect(await request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up", need: { kind: "key", service: "gemini" } } });
  });

  describe("the voice on this computer", () => {
    afterAll(async () => {
      await request("DELETE", "/api/voice/local");
      await request("PATCH", "/api/voice/settings", { callService: "elevenlabs", language: "auto" });
    });

    const useIt = async (more: object = {}) => (await request("PATCH", "/api/voice/settings", { callService: "local", dictationHears: { from: "local" }, ...more })).body.voice;
    const inUse = async () => (await request("GET", "/api/config")).body.voice;
    const stillToBeDownloaded = async () => {
      const { inUse: id, builtIn } = (await request("GET", "/api/voice/presets")).body as VoicePresets;
      return builtIn.find((preset) => preset.id === id)!.needs.flatMap((need) => need.kind === "download" ? need.downloads : []);
    };
    const filesOf = (models: readonly string[]) => LOCAL_MODELS.filter(({ id }) => models.includes(id)).flatMap(({ files, needs }) => [...files, ...needs.flat()]);
    const putFilesOfTheRightSize = (files: readonly ModelFile[]) => {
      for (const { path, bytes } of files.flatMap<{ path: string; bytes: number }>((file) => file.unzipsTo ? [file.unzipsTo] : file.keepFromArchive ?? [file])) {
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

    it("asks for the download before a call in English or whatever is spoken, and names any other language it is asked for", async () => {
      const { bot } = (await request("POST", "/api/bots", {})).body, asksForTheDownload = { status: 409, body: { trouble: "nothing-set-up", need: { kind: "download", model: "tinyasr", downloads: ["tinyasr-en-es-it-pt"] } } };
      const start = () => request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop" });
      await useIt({ language: "es-MX" });
      expect(await start()).toMatchObject({ status: 502, body: { trouble: "service", language: "es-MX" } });
      await request("PATCH", `/api/bots/${bot.id}`, { voiceLanguage: "en" });
      expect(await start()).toMatchObject(asksForTheDownload);
      await request("PATCH", `/api/bots/${bot.id}`, { voiceLanguage: "auto" });
      await useIt({ language: "auto" });
      expect(await start()).toMatchObject(asksForTheDownload);
    });

    it("stays picked once removed, and is still to be downloaded", async () => {
      expect(await useIt()).toMatchObject({ callService: "local", dictationThrough: "local" });
      const asksFor = await stillToBeDownloaded();
      expect(asksFor).toContain("tinyasr-en-es-it-pt");
      putFilesOfTheRightSize(filesOf(asksFor));
      expect(await stillToBeDownloaded()).toEqual([]);
      expect((await request("DELETE", "/api/voice/local")).body).toMatchObject({ model: { phase: "missing" } });
      expect(await inUse()).toMatchObject({ callService: "local", dictationThrough: "local" });
      expect(await stillToBeDownloaded()).toEqual(asksFor);
      expect(await dictationAnswers()).toEqual({ type: "failed", why: "nothing-set-up" });
    });

    it("is no longer in use once cancelled half-way", async () => {
      expect(await useIt()).toMatchObject({ callService: "local", dictationThrough: "local" });
      putFilesOfTheRightSize(filesOf(await stillToBeDownloaded()).slice(0, 1));
      expect((await request("POST", "/api/voice/local/cancel")).body).toMatchObject({ model: { phase: "missing" } });
      expect(await inUse()).toMatchObject({ callService: null, dictationThrough: "local" });
    });

    it("says nothing is set up when picked for dictation before it is downloaded", async () => {
      await useIt();
      expect(await dictationAnswers()).toEqual({ type: "failed", why: "nothing-set-up" });
    });

    it.each([["de", { type: "failed", why: "english-only" }], ["es-MX", { type: "failed", why: "english-only" }], ["en", { type: "open" }], ["auto", { type: "open" }]])("answers a dictation in %s with %j", async (language, answer) => {
      putFilesOfTheRightSize(MODEL_FILES);
      await useIt({ language, dictationHears: { from: "local", model: MOONSHINE.id } });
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

  const modelsAt = async (path: string) => (await request("GET", `/api/voice/services/${path}`)).body as VoiceModels;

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
    expect((await settle({ dictationHears: { from: "deepgram", model: "nova-2-general" }, models: { elevenlabs: { voice: "eleven_v3_conversational" } } })).models).toEqual({ elevenlabs: { voice: "eleven_v3_conversational" } });
    expect(await modelsAt("deepgram/models/hearing")).toMatchObject({ picked: "nova-2-general", inUse: "nova-2-general" });
    expect(await modelsAt("deepgram/models/hearing")).not.toHaveProperty("dropped");
    const wordsReachDictation = async () => ((await request("GET", "/api/voice/services")).body.services as VoiceServiceStatus[]).find(({ id }) => id === "deepgram")!.acts.wordsInDictation;
    expect(await wordsReachDictation(), "the model dictation hears with takes no words to know").toBe(false);
    await settle({ dictationHears: { from: "deepgram" } });
    expect(await wordsReachDictation(), "the recommended model takes them").toBe(true);
    await settle({ dictationHears: { from: "deepgram", model: "nova-2-general" } });
    dictation.deepgramListsModels = false;
    expect(await modelsAt("deepgram/models/hearing")).toEqual({ trouble: "service", recommended: "nova-3", picked: "nova-2-general", inUse: "nova-2-general", models: [{ id: "nova-3", name: "Nova-3" }, { id: "nova-2-general", name: "Nova-2 General" }] });
    dictation.deepgramListsModels = true;
    await settle({ dictationHears: { from: "deepgram", model: "nova-1-last-year" } });
    expect(await modelsAt("deepgram/models/hearing")).toMatchObject({ dropped: true, picked: "nova-1-last-year", inUse: "nova-3" });
    expect(await settle({ dictationHears: null })).toMatchObject({ dictationHears: null, models: { elevenlabs: { voice: "eleven_v3_conversational" } } });
    expect((await request("PATCH", "/api/voice/settings", { models: { deepgram: { hearing: "nova-2-general" } } })).status).toBe(400);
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
    const { bot } = (await request("POST", "/api/bots", { name: "Quill" })).body as { bot: { id: string } }, start = (running: { callId?: string } = {}) => request("POST", "/api/voice/call/start", { botId: bot.id, client: "desktop", ...running });
    expect(await settle({ callService: "gemini", pause: "eager", words: ["Nguyễn"], models: { gemini: { answering: "gemini-4-live" } } })).toMatchObject({ pause: "eager", words: ["Nguyễn"], models: { gemini: { answering: "gemini-4-live" } } });
    const opening = standIns.gemini.nextCall(), { body: { call: { callId } } } = await start();
    const [{ setup }] = (await opening).received as [{ setup: Record<string, any> }];
    expect([setup.model, setup.inputAudioTranscription.customVocabulary, setup.realtimeInputConfig?.automaticActivityDetection.silenceDurationMs]).toEqual(["models/gemini-4-live", expect.arrayContaining(["Nguyễn", "Quill"]), 500]);

    await settle({ pause: "patient", words: ["Tako"], models: { gemini: { answering: null } } });
    const goingOn = standIns.gemini.nextCall();
    expect(await start({ callId })).toMatchObject({ body: { call: { callId, status: "live" } } });
    const [{ setup: later }] = (await goingOn).received as [{ setup: Record<string, any> }];
    expect([later.model, later.inputAudioTranscription.customVocabulary, later.realtimeInputConfig?.automaticActivityDetection.silenceDurationMs]).toEqual(["models/gemini-live-1", expect.arrayContaining(["Tako", "Quill"]), 1200]);

    expect(later.inputAudioTranscription.customVocabulary).not.toContain("Nguyễn");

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
    expect((await request("PATCH", "/api/voice/settings", { dictationHears: { from: "deepgram" } })).status).toBe(200);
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
    expect(output()).not.toContain(token);
  }, 30_000);

  it("lets no key and nothing that was said into the log or the list of messages", () => {
    const traced = readFileSync(trace, "utf8");
    expect(traced).toMatch(/in session\.delegation\.created/);
    for (const text of [output(), traced]) {
      expect(text).not.toContain(key);
      expect(text).not.toMatch(/times seven|zebra|signed|token=/i);
    }
  });
});
