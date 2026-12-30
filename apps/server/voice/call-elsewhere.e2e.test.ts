import { once } from "node:events";
import { chmodSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { CallStart } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState } from "../../../packages/shared/wire.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { setMode } from "../testing/permission-mode.ts";
import { openSse } from "../testing/sse.ts";
import { signInAsPerson } from "../testing/your-computer.ts";
import { OPENAI_MODELS_AT_NO_REAL_ADDRESS, STAND_IN_KEYS, type StandIn } from "./stand-in/call.ts";
import { startDeepgramStandIn, type DeepgramStandInCall } from "./stand-in/deepgram.ts";
import { startElevenLabsStandIn } from "./stand-in/elevenlabs.ts";
import { startOpenAiStandIn } from "./stand-in/openai.ts";
import { joinSound } from "./stand-in/page.ts";

const TESTING = join(dirname(fileURLToPath(import.meta.url)), "..", "testing");
const FAKE_CLAUDE = join(TESTING, "fake-claude-cli.ts");
const FAKE_ACP = join(TESTING, "fake-acp-cli.ts");
const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\na=setup:actpass\r\n";
const SECOND_REPLY = "hello from fake claude";
const posixOnly = describe.skipIf(process.platform === "win32");

interface Bot { id: string; threadId: string; name: string; busy?: boolean }
interface Line { role: string; kind: string; text?: string; via?: string; callId?: string; card?: { requestId?: string; answered?: string; answeredBy?: unknown }; call?: Record<string, unknown> }

posixOnly("a call to a bot on another computer", () => {
  let service: StandIn<DeepgramStandInCall>;
  let openAi: Awaited<ReturnType<typeof startOpenAiStandIn>>;
  let elevenLabs: Awaited<ReturnType<typeof startElevenLabsStandIn>>;
  let neverAnswers: Server;
  let linked: LinkedServers;
  let here: LinkedServer;
  let there: LinkedServer;
  let nova: Bot;
  let quill: Bot;
  let moss: Bot;
  let basil: Bot;
  let person: string;

  const api = async (server: LinkedServer, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as any };
  };
  const start = (bot: Pick<Bot, "id" | "threadId">, more: object = {}, headers?: Record<string, string>) => api(here, "POST", "voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop", ...more }, headers);
  const end = (callId: string) => api(here, "POST", "voice/call/end", { callId });
  const running = async (server = here) => (await api(server, "GET", "voice/call")).body.call as LiveCallState | null;
  const lines = async (threadId: string): Promise<Line[]> => (await api(here, "GET", `threads/${threadId}/messages`)).body.messages;
  const talk = async (bot: Pick<Bot, "id" | "threadId">, more?: object, headers?: Record<string, string>) => {
    const opening = service.nextCall();
    const started = await start(bot, more, headers);
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { call, sound } = started.body as Extract<CallStart, { call: LiveCallState }>;
    return { call, sound, line: await opening, page: await joinSound(here.url, call.callId) };
  };
  const make = async (server: LinkedServer, name: string, modelSelection?: object) => {
    const { bot } = (await api(server, "POST", "bots", { name })).body as { bot: Bot };
    if (modelSelection) expect((await api(server, "PATCH", `bots/${bot.id}`, { modelSelection })).status).toBe(200);
    return bot;
  };

  const ringsOnBoth = async (starting: Promise<{ body: unknown } | null>) => {
    let refused: unknown;
    void starting.then((answer) => { refused = answer?.body; }, () => {});
    for (const server of [here, there]) await expect.poll(async () => (await running(server))?.status ?? refused, { timeout: 10_000 }).toBe("connecting");
  };
  const startAgain = async (server: LinkedServer) => {
    await server.start();
    await vi.waitFor(async () => expect((await api(server, "GET", "devices")).body.devices).toEqual([here, there].map(() => expect.objectContaining({ online: true }))), { timeout: 15_000 });
  };

  beforeAll(async () => {
    for (const fake of [FAKE_CLAUDE, FAKE_ACP]) chmodSync(fake, 0o755);
    service = await startDeepgramStandIn();
    elevenLabs = await startElevenLabsStandIn();
    openAi = await startOpenAiStandIn();
    neverAnswers = createServer(() => {}).listen(0, "127.0.0.1");
    await once(neverAnswers, "listening");
    linked = await launchLinkedServers(["Studio PC", "Workshop PC"], {
      env: { ...service.env, ...elevenLabs.env, ...openAi.env, TAKO_GEMINI_LIVE_URL: `ws://127.0.0.1:${(neverAnswers.address() as AddressInfo).port}/live`, TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good, TAKO_TTS_KEY: STAND_IN_KEYS.good, TAKO_NO_TEST_BOTS: "1" },
      instances: {
        ...OPENAI_MODELS_AT_NO_REAL_ADDRESS,
        claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_REPLIES: JSON.stringify(["Six times seven is 42."]) } },
        questions: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "question" }, config: { cli: FAKE_ACP, fullAuto: false } },
        neverDone: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_MODE: "hang" } },
        asks: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "permission" }, config: { cli: FAKE_ACP, fullAuto: false } },
      },
    });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
    await api(here, "PUT", "home", { home: here.id });
    const { payload } = (await api(here, "POST", "mobile/pairing", { companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] })).body;
    person = (await api(here, "POST", "mobile/redeem", { secret: payload.grant.secret, attemptId: "call-elsewhere-0001", device: { name: "A phone", platform: "ios" } })).body.token;
    nova = await make(here, "Nova");
    quill = await make(there, "Quill");
    moss = await make(there, "Moss", { instanceId: "asks", model: "fake-model" });
    basil = await make(there, "Basil");
    await vi.waitFor(async () => expect((await api(here, "GET", "bots?messages=0")).body.bots.map(({ id }: Bot) => id)).toEqual(expect.arrayContaining([quill.id, moss.id, basil.id])), { timeout: 45_000, interval: 250 });
  }, 120_000);

  afterEach(async () => {
    const left = await running();
    if (left) await end(left.callId);
    await expect.poll(() => running(there), { timeout: 10_000 }).toBeNull();
  }, 20_000);

  afterAll(async () => {
    await linked?.close();
    neverAnswers?.close();
    await Promise.all([service?.stop(), elevenLabs?.stop(), openAi?.stop()]);
  }, 60_000);

  it.each([["on this computer", () => nova], ["on the other computer", () => quill]])("carries the sound, hands a job over, speaks the answer and leaves its record, for a bot %s", async (_where, who) => {
    const bot = who();
    const events = await openSse(`${here.url}/api/events`);
    const { call, sound, line, page } = await talk(bot);
    expect(call).toMatchObject({ botId: bot.id, threadId: bot.threadId, client: "desktop", service: "deepgram" });
    expect(sound).toEqual({ kind: "relay", outputRate: 24_000 });
    expect(line.settings!.agent.think.prompt).toContain(`You are ${bot.name}`);
    expect(await running()).toMatchObject({ callId: call.callId });
    expect((await running())!.calledFrom).toBeUndefined();
    if (bot === quill) expect((await running(there))!.calledFrom).toEqual({ id: here.id, name: "Studio PC" });
    page.socket.send(Buffer.alloc(3_200));
    await line.until(() => line.microphoneBytes === 3_200);

    line.person("what is six times seven", { delegate: "Six times seven" });
    await page.hearsToTheEnd("Six times seven is 42.");
    expect(page.soundBytes()).toBeGreaterThan(24_000);
    line.startTalking();
    await expect.poll(() => page.of("person").at(-1)?.speaking, { timeout: 5_000 }).toBe(true);
    line.finishTalking("thanks", { say: "You are welcome." });
    await page.hearsToTheEnd("You are welcome.");
    line.person("did the answer come yet");
    expect(await line.looksUp("session_search", { query: "six seven" })).toContain("[Six] times [seven] is 42.");
    expect(await line.looksUp()).toMatch(/^This chat: not working right now\..*The last result came/s);
    expect(await line.looksUp("look_at_commands")).toMatch(/echo hi\n  started .*ended well/);

    expect((await api(here, "POST", `bots/${bot.id}/messages`, { text: "https://example.com/spring", sendId: `typed-${bot.id}` })).body).toMatchObject({ ok: true });
    await line.asksToSay("https://example.com/spring");

    expect(await end(call.callId)).toMatchObject({ status: 200, body: { call: { callId: call.callId, status: "ended", endReason: "hung-up" } } });
    await line.until(() => line.closed, 5_000).catch(() => expect(line.closed).toBe(true));
    expect(await running()).toBeNull();
    const row = await events.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.kind === "call");
    expect(row.message.call).toMatchObject({ callId: call.callId, botId: bot.id, client: "desktop", endReason: "hung-up" });
    expect(events.frames.filter((frame) => frame.kind === "live.call" && frame.call.callId === call.callId).map(({ call: { status } }) => status)).toEqual(expect.arrayContaining(["live", "ended"]));
    events.close();
    expect((await lines(bot.threadId)).filter(({ via }) => via === "call").map(({ role, text, callId }) => [role, text, callId])).toContainEqual(["user", "Six times seven", call.callId]);

    const words = (headers?: Record<string, string>) => api(here, "GET", `voice/call/${call.callId}/words?threadId=${bot.threadId}`, undefined, headers);
    expect((await words()).status, "a bot's own shell asks like this").toBe(403);
    const said = (await words({ origin: "capacitor://localhost", authorization: `Bearer ${person}` })).body.turns.map(({ who: speaker, text }: { who: string; text: string }) => `${speaker}: ${text}`);
    expect(said).toEqual(expect.arrayContaining(["person: what is six times seven", "bot: Six times seven is 42.", "person: thanks", "bot: You are welcome."]));
  }, 90_000);

  it("uses the ElevenLabs agent picked on this computer, until it is let go", async () => {
    expect((await api(here, "PUT", "voice/elevenlabs/agent", { whose: "tako" })).body).toMatchObject({ agent: { whose: "tako" } });
    expect((await api(here, "PATCH", "voice/settings", { callService: "elevenlabs" })).status).toBe(200);
    try {
      const picked = async () => (await api(there, "GET", "voice/elevenlabs/agent")).body;
      await expect.poll(picked, { timeout: 20_000 }).toMatchObject({ agent: { whose: "tako" } });
      await expect.poll(async () => (await api(there, "GET", "config")).body.voice.callService, { timeout: 20_000 }).toBe("elevenlabs");
      expect((await api(there, "GET", "config")).body.voice.elevenLabsAgent).toBe((await picked()).agent.id);
      const opening = elevenLabs.nextCall(), started = await start(quill);
      expect(started).toMatchObject({ status: 201, body: { call: { service: "elevenlabs" } } });
      const page = await joinSound(here.url, started.body.call.callId);
      (await opening).say("Hello from the call.");
      await page.hearsToTheEnd("Hello from the call.");
      await end(started.body.call.callId);
      expect((await api(here, "DELETE", "voice/elevenlabs/tako-agent")).body).toMatchObject({ agent: null });
      await expect.poll(picked, { timeout: 20_000 }).toMatchObject({ agent: null, takoAgent: false });
      expect((await api(there, "GET", "config")).body.voice.elevenLabsAgent).toBeNull();
      expect(await start(quill)).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
    } finally {
      await api(here, "PATCH", "voice/settings", { callService: "deepgram" });
      await expect.poll(async () => (await api(there, "GET", "config")).body.voice.callService, { timeout: 20_000 }).toBe("deepgram");
    }
  }, 90_000);

  it("passes the page's direct line to OpenAI on, and says on every window why the call ended", async () => {
    for (const server of [here, there]) {
      const saved = await api(server, "PUT", "config", { openai: { key: STAND_IN_KEYS.good } });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    }
    expect((await api(here, "PATCH", "voice/settings", { callService: "openai" })).status).toBe(200);
    try {
      await expect.poll(async () => (await api(there, "GET", "config")).body.voice.callService, { timeout: 20_000 }).toBe("openai");
      expect(await start(quill)).toEqual({ status: 200, body: { next: "offer" } });
      const events = await openSse(`${here.url}/api/events`), opening = openAi.nextCall();
      const started = await start(quill, { offer: OFFER });
      expect(started).toMatchObject({ status: 201, body: { sound: { kind: "direct", answer: expect.stringContaining("v=0") } } });
      const { callId } = started.body.call;
      await joinSound(here.url, callId);
      const line = await opening;
      line.giveUp();
      const over = await events.until((frame) => frame.kind === "live.call" && frame.call.callId === callId && frame.call.status === "ended", 20_000);
      events.close();
      expect(over.call).toMatchObject({ endReason: "error", trouble: "service" });
    } finally {
      await api(here, "PATCH", "voice/settings", { callService: "deepgram" });
      await expect.poll(async () => (await api(there, "GET", "config")).body.voice.callService, { timeout: 20_000 }).toBe("deepgram");
    }
  }, 60_000);

  it("keeps the whole of a voice that this computer says it played", async () => {
    const { call, line, page } = await talk(quill);
    const story = "one two three four five six seven eight nine ten";
    line.person("tell me a story", { say: story, seconds: 8 });
    await expect.poll(() => page.of("voice-end").length, { timeout: 5_000 }).toBe(1);
    page.socket.send(JSON.stringify({ type: "heard", turn: page.of("voice-end")[0]!.turn, ms: 8_000 }));
    page.socket.send(Buffer.alloc(3_200));
    await line.until(() => line.microphoneBytes === 3_200);
    await end(call.callId);
    const kept = await api(here, "GET", `voice/call/${call.callId}/words?threadId=${quill.threadId}`, undefined, { origin: "capacitor://localhost", authorization: `Bearer ${person}` });
    expect(kept.body.turns.map(({ text }: { text: string }) => text)).toEqual(["tell me a story", story]);
  }, 40_000);

  it("takes a spoken yes for a card of a bot on the other computer", async () => {
    await setMode(here.url, "supervised");
    await expect.poll(async () => (await api(there, "GET", "config")).body.permissions?.mode, { timeout: 20_000 }).toBe("supervised");
    const { line, page } = await talk(moss);
    line.person("run the check", { delegate: "Run the check" });
    await page.hearsToTheEnd("Yes or no?");
    line.person("yes", { delegate: "Yes" });
    await expect.poll(async () => (await lines(moss.threadId)).find(({ card }) => card?.answered === "allow")?.card, { timeout: 20_000 }).toMatchObject({ answeredBy: { via: "call" } });
  }, 60_000);

  it("stops a bot on the other computer that is named with a stop while the called bot asks a question, and leaves the question open", async () => {
    const wren = await make(here, "Wren", { instanceId: "questions", model: "fake-model" }), juniper = await make(there, "Juniper", { instanceId: "neverDone", model: "claude-fake" });
    const isBusy = async () => (await api(here, "GET", "bots?messages=0")).body.bots.find(({ id }: Bot) => id === juniper.id)?.busy ?? false;
    await expect.poll(async () => (await api(here, "POST", `bots/${juniper.id}/messages`, { text: "sweep the mail" })).status, { timeout: 45_000 }).toBeLessThan(300);
    await expect.poll(isBusy, { timeout: 20_000 }).toBe(true);
    const { line, page } = await talk(wren);
    line.person("paint it", { delegate: "Paint it" });
    await page.hearsToTheEnd("Which color? Blue, Green?");
    line.person("stop, Juniper", { delegate: "Stop Juniper." });
    await expect.poll(isBusy, { timeout: 20_000 }).toBe(false);
    const card = async () => (await lines(wren.threadId)).find((message) => message.card?.requestId)?.card;
    expect((await card())!.answered).toBeUndefined();
    line.person("blue", { delegate: "Blue" });
    await expect.poll(async () => (await card())?.answered, { timeout: 20_000 }).toBe("answer");
  }, 120_000);

  it("holds one call at a time over both computers, and the next one starts right after a hang-up", async () => {
    const first = await talk(quill);
    expect(await start(nova)).toMatchObject({ status: 409, body: { trouble: "busy", activeCall: { callId: first.call.callId } } });
    expect(await start(basil)).toMatchObject({ status: 409, body: { trouble: "busy", activeCall: { callId: first.call.callId } } });
    void end(first.call.callId);
    const second = await talk(basil);
    void end(second.call.callId);
    const third = await talk(nova);
    expect(await start(quill)).toMatchObject({ status: 409, body: { trouble: "busy", activeCall: { callId: third.call.callId } } });
  }, 60_000);

  it("starts a new call at once when the page of the last one went away before it joined, on either computer", async () => {
    for (const [left, next] of [[quill, quill], [quill, nova], [nova, nova], [nova, quill]] as const) {
      const unheard = await start(left);
      expect(unheard.status).toBe(201);
      const { call } = await talk(next);
      expect(call.callId).not.toBe(unheard.body.call.callId);
      expect(await start(left), "the page of this one is there").toMatchObject({ status: 409, body: { trouble: "busy" } });
      await end(call.callId);
    }
  }, 60_000);

  it("ends a paired phone's call as signed out when the phone is unpaired", async () => {
    const phone = { "x-tako-companion": "1", "x-tako-companion-device": "phone-e2e" };
    const { call, line } = await talk(quill, { client: "ios" }, phone);
    expect(await api(here, "POST", "voice/device-revoked", {}, phone)).toMatchObject({ status: 200, body: { call: { callId: call.callId } } });
    await line.until(() => line.closed, 5_000).catch(() => expect(line.closed).toBe(true));
    await expect.poll(async () => (await lines(quill.threadId)).find((message) => message.call?.callId === call.callId)?.call, { timeout: 10_000 }).toMatchObject({ endReason: "signed-out" });
    expect((await start(quill, { client: "ios" }, phone)).status).toBe(401);
  }, 40_000);

  it("reaches a chat that runs on another computer than its bot, in the bot's own voice", async () => {
    expect((await api(here, "PATCH", `bots/${nova.id}`, { voices: { deepgram: "flux-warren-en" }, description: "Counts the reeds at dawn." })).status).toBe(200);
    const opened = await api(here, "POST", `bots/${nova.id}/device-threads`, { device: there.id, threadId: nova.threadId, message: "Do the sums." }, await signInAsPerson(here.url));
    expect(opened.status, JSON.stringify(opened.body)).toBe(201);
    const hosted = async () => (await api(here, "GET", "bots?messages=0")).body.bots.find(({ id }: Bot) => id === nova.id).tasks.find((task: { hostedOn?: string }) => task.hostedOn === there.id) as { threadId: string; busy?: boolean } | undefined;
    await expect.poll(async () => {
      const task = await hosted();
      return task && !task.busy && (await lines(task.threadId)).some(({ role, text }) => role === "bot" && text === "Six times seven is 42.");
    }, { timeout: 30_000 }).toBe(true);
    const { threadId } = (await hosted())!;
    const { call, line, page } = await talk({ id: nova.id, threadId });
    expect(line.settings!.agent.think.prompt).toContain("You are Nova");
    expect(line.settings!.agent.think.prompt).toContain("Counts the reeds at dawn.");
    expect(JSON.stringify(line.settings!.agent.speak)).toContain("flux-warren-en");
    expect((await api(here, "PATCH", `bots/${nova.id}`, { voices: { deepgram: "flux-cole-en" } })).status).toBe(200);
    await line.until(() => line.said("UpdateSpeak").some((message) => JSON.stringify(message).includes("flux-cole-en")));
    line.person("what is six times seven", { delegate: "Six times seven" });
    await page.hearsToTheEnd(SECOND_REPLY);
    await end(call.callId);
    await expect.poll(async () => (await lines(threadId)).find((message) => message.call)?.call, { timeout: 10_000 }).toMatchObject({ callId: call.callId });

    const atItsComputer = await api(there, "POST", "voice/call/start", { botId: nova.id, threadId, client: "desktop" });
    expect(atItsComputer, "called at the computer the chat runs on").toMatchObject({ status: 201, body: { call: { botId: nova.id, threadId } } });
    await api(there, "POST", "voice/call/end", { callId: atItsComputer.body.call.callId });

    const botsComputerIsOnline = async (online: boolean) => expect.poll(async () => (await api(there, "GET", "devices")).body.devices.find(({ id }: { id: string }) => id === here.id).online, { timeout: 20_000 }).toBe(online);
    there.signedOutOfTailscale(true);
    try {
      await botsComputerIsOnline(false);
      const opening = service.nextCall();
      const started = await api(there, "POST", "voice/call/start", { botId: nova.id, threadId, client: "desktop" });
      expect(started, "called while the bot's own computer can't be reached").toMatchObject({ status: 201, body: { call: { botId: nova.id, threadId } } });
      expect(JSON.stringify((await opening).settings!.agent.speak), "the standard voice").not.toContain("flux-cole-en");
      await api(there, "POST", "voice/call/end", { callId: started.body.call.callId });
    } finally {
      there.signedOutOfTailscale(false);
      await botsComputerIsOnline(true);
    }
  }, 90_000);

  it("ends with the reason when the connection to the other computer breaks, and goes on with the same call once it is back", async () => {
    const events = await openSse(`${here.url}/api/events`);
    const { call, page } = await talk(quill);
    there.signedOutOfTailscale(true);
    await expect.poll(() => page.of("ended"), { timeout: 40_000 }).toEqual([{ type: "ended", trouble: "bot-away", device: "Workshop PC" }]);
    expect((await events.until((frame) => frame.kind === "live.call" && frame.call.callId === call.callId && frame.call.status === "ended")).call).toMatchObject({ trouble: "bot-away", device: "Workshop PC" });
    events.close();
    expect(await running()).toBeNull();
    there.signedOutOfTailscale(false);
    await expect.poll(async () => (await running())?.paused, { timeout: 40_000 }).toBe(true);
    const again = await talk(quill, { callId: call.callId });
    expect(again.call.callId).toBe(call.callId);
    again.line.person("are you there", { say: "Yes, I am back." });
    await again.page.hearsToTheEnd("Yes, I am back.");
  }, 120_000);

  describe("while it rings", () => {
    beforeAll(async () => {
      for (const server of [here, there]) expect((await api(server, "PUT", "config", { tts: { geminiKey: STAND_IN_KEYS.good } })).status).toBe(200);
      expect((await api(here, "PATCH", "voice/settings", { callService: "gemini" })).status).toBe(200);
      await vi.waitFor(async () => expect((await api(there, "GET", "config")).body.voice.callService).toBe("gemini"), { timeout: 20_000 });
    }, 40_000);

    afterAll(async () => {
      await api(here, "PATCH", "voice/settings", { callService: "deepgram" });
      await vi.waitFor(async () => expect((await api(there, "GET", "config")).body.voice.callService).toBe("deepgram"), { timeout: 20_000 });
    }, 40_000);

    it("ends on both computers at once when the caller's phone is unpaired, and says so", async () => {
      const phone = { "x-tako-companion": "1", "x-tako-companion-device": "phone-rings" };
      const answer = start(quill, { client: "ios" }, phone);
      await ringsOnBoth(answer);
      await api(here, "POST", "voice/device-revoked", {}, phone);
      expect(await answer).toMatchObject({ status: 401, body: { trouble: "signed-out" } });
      await expect.poll(() => running(there), { timeout: 3_000 }).toBeNull();
      expect(await running()).toBeNull();
    }, 40_000);

    it("says the other computer can't be reached when Tako there closes", async () => {
      const answer = start(quill);
      await ringsOnBoth(answer);
      await there.stopKeepingTailscaleOnline();
      expect(await answer).toMatchObject({ status: 503, body: { trouble: "bot-away", device: "Workshop PC" } });
      await startAgain(there);
    }, 90_000);

    it("ends on the other computer when Tako here closes", async () => {
      const answer = start(quill).catch(() => null);
      await ringsOnBoth(answer);
      await here.stopKeepingTailscaleOnline();
      await expect.poll(() => running(there), { timeout: 3_000 }).toBeNull();
      await answer;
      await startAgain(here);
    }, 90_000);
  });

  it("says that the bot is moving when it goes to another computer during its call", async () => {
    const mover = await make(here, "Scout");
    const { page } = await talk(mover);
    expect((await api(here, "POST", `device-moves/${mover.id}`, { deviceId: there.id })).status).toBe(202);
    await expect.poll(() => page.of("ended"), { timeout: 45_000 }).toEqual([{ type: "ended", trouble: "bot-moving" }]);
    await vi.waitFor(async () => expect((await start(mover)).status).toBe(201), { timeout: 30_000, interval: 500 });
  }, 90_000);

  it("ends with the reason when Tako on the other computer closes", async () => {
    const { page } = await talk(quill);
    await there.stopKeepingTailscaleOnline();
    await expect.poll(() => page.of("ended"), { timeout: 20_000 }).toEqual([{ type: "ended", trouble: "bot-away", device: "Workshop PC" }]);
    expect(await running()).toBeNull();
    expect(await start(quill)).toMatchObject({ status: 503, body: { trouble: "bot-away", device: "Workshop PC" } });
    await there.start();
  }, 90_000);
});
