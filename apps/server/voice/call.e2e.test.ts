// POSIX-gated: the fakes are shebang scripts.
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WebSocket } from "ws";
import { describe, expect, it } from "vite-plus/test";

import { openSse } from "../testing/sse.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { joinSound } from "./stand-in/page.ts";
import { base, createBot, current, get, home, isBusy, lines, onACallServer, output, post, prompts, request, service, startCall, stop, trace, words } from "./testing/call-server.ts";

const REFUSED_KEY = "stand-in-refused-key";
const posixOnly = describe.skipIf(process.platform === "win32");

posixOnly("a call through a voice service", () => {
  onACallServer();

  it("on Automatic goes by the languages of the chat, not by one short word heard in another, and still follows a real change", async () => {
    const bot = await createBot();
    for (const text of ["bạn kiểm tra lịch của mình ngày mai nhé", "please check what the weather is", "cảm ơn, còn cuối tuần thì sao?"]) {
      expect((await post(`/api/bots/${bot.id}/messages`, { text })).status).toBe(202);
      await expect.poll(() => isBusy(bot.id), { timeout: 20_000 }).toBe(false);
    }
    const { line, page } = await startCall(bot);
    const { listen, speak } = line.settings!.agent;
    expect(listen.provider.language_hints?.slice(0, 2)).toEqual(["vi", "en"]);
    expect(speak.provider.model).toMatch(/-vi$/);

    line.hearsLanguage = "gu";
    line.person("હેલો", { say: "Chào bạn." });
    await page.hearsToTheEnd("Chào bạn.");
    expect(line.said("UpdateSpeak")).toEqual([]);

    line.hearsLanguage = "fr";
    line.person("Est-ce qu'on peut parler français maintenant ?", { say: "Bien sûr." });
    await page.hearsToTheEnd("Bien sûr.");
    expect(line.said("UpdateSpeak").map((message) => message.speak.provider.model)).toEqual([expect.stringMatching(/-fr$/)]);
  }, 90_000);

  it("keeps both sides' words on this computer, away from the bot and the log, and drops them with the chat", async () => {
    const bot = await createBot();
    const events = await openSse(`${base}/api/events`);
    const { call, line, page, hangUp } = await startCall(bot);
    line.person("good morning", { say: "Good morning, zebra lover." });
    await page.hearsToTheEnd("zebra");
    line.person("what is six times seven", { delegate: "Six times seven" });
    await page.hearsToTheEnd("42");
    line.person("thanks, giraffe", { say: "You are welcome, walrus." });
    await page.hearsToTheEnd("walrus");
    await hangUp();
    expect((await request("GET", `/api/voice/call/${call.callId}/words?threadId=${bot.threadId}`)).status, "a bot's own shell asks like this").toBe(403);
    const kept = await words(bot.threadId, call.callId);
    expect(kept.map(({ who, text }) => `${who}: ${text}`)).toEqual([
      "person: good morning", "bot: Good morning, zebra lover.", "person: what is six times seven",
      "bot: I'm on it.", "bot: Six times seven is 42.", "person: thanks, giraffe", "bot: You are welcome, walrus.",
    ]);
    const row = await events.until((frame) => frame.kind === "message" && frame.threadId === bot.threadId && frame.message?.kind === "call");
    events.close();
    expect(row.message).toMatchObject({ role: "bot", call: { callId: call.callId, botId: bot.id, client: "desktop", endReason: "hung-up" } });
    expect(JSON.stringify(events.frames)).not.toMatch(/zebra|walrus|giraffe/);

    expect((await post(`/api/bots/${bot.id}/messages`, { text: "and eight times seven?" })).status).toBe(202);
    const seenByEngine = () => readdirSync(prompts).filter((name) => name.endsWith(".json")).map((name) => readFileSync(join(prompts, name), "utf8")).join("\n");
    await expect.poll(seenByEngine, { timeout: 20_000 }).toContain("and eight times seven?");
    expect(seenByEngine()).not.toMatch(/zebra|walrus|giraffe/);
    expect(output).not.toMatch(/zebra|walrus|giraffe|six times seven/i);
    await stop(bot.id);

    const next = await startCall(bot);
    expect(JSON.stringify(next.line.settings!.agent.context.messages)).toContain("Six times seven is 42.");
    expect(JSON.stringify(next.line.settings!.agent.context.messages)).not.toContain("Call with");
    await next.hangUp();

    expect(existsSync(join(home, ".tako", "call-words", bot.threadId))).toBe(true);
    expect((await request("DELETE", `/api/bots/${bot.id}`)).status).toBeLessThan(300);
    await expect.poll(() => existsSync(join(home, ".tako", "call-words", bot.threadId)), { timeout: 10_000 }).toBe(false);
  }, 90_000);

  it("keeps only what was heard when the person talks over the voice", async () => {
    const bot = await createBot();
    const { call, line, page, hangUp } = await startCall(bot);
    const story = "one two three four five six seven eight nine ten";
    line.person("tell me a story", { say: story, seconds: 4 });
    await expect.poll(page.soundBytes, { timeout: 5_000 }).toBe(4 * 24_000 * 2);
    line.person("stop");
    await expect.poll(() => page.of("stop").length, { timeout: 2_000 }).toBe(1);
    const kept = async () => (await words(bot.threadId, call.callId)).find(({ who }) => who === "bot")?.text;
    await expect.poll(kept, { timeout: 5_000 }).toMatch(/^one\b/);
    expect(story.startsWith((await kept())!)).toBe(true);
    expect((await kept())!.length).toBeLessThan(story.length);
    await hangUp();
  }, 40_000);

  it("keeps nothing of a result that still waited behind the voice the person talked over", async () => {
    const { call, line, page, hangUp } = await startCall(await createBot());
    line.say("one two three four five six seven eight nine ten", 8);
    line.say("The result is in.");
    await expect.poll(() => page.of("voice-end").length, { timeout: 5_000 }).toBe(2);
    line.person("stop");
    await expect.poll(() => page.of("stop").length, { timeout: 2_000 }).toBe(1);
    await hangUp();
    const said = (await words(call.threadId, call.callId)).filter(({ who }) => who === "bot").map(({ text }) => text);
    expect(said).toEqual([expect.stringMatching(/^one two(?!.* ten)/)]);
  }, 30_000);

  it.each([[401, "key"], [402, "allowance"]] as const)("with a saved key the service answers with %i, says the trouble is %s, and leaves the line free and no row", async (status, trouble) => {
    const bot = await createBot();
    service.answerGoodKeyWith(status);
    try {
      expect(await post("/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 502, body: { trouble, service: "deepgram" } });
      expect(await current()).toBeNull();
      expect((await lines(bot.threadId)).filter(({ kind }) => kind === "call")).toEqual([]);
    } finally {
      service.answerGoodKeyWith(null);
    }
  }, 30_000);

  it("says nothing is set up before a key is saved", async () => {
    const bot = await createBot();
    const saveKey = async (deepgramKey: string) => expect((await request("PUT", "/api/config", { tts: { deepgramKey } })).status).toBe(200);
    await saveKey("");
    try {
      expect(await post("/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
    } finally {
      await saveKey(STAND_IN_KEYS.good);
    }
  }, 30_000);

  it("gives a call's sound to no other website open in a browser here", async () => {
    const { call } = await startCall(await createBot());
    const other = new WebSocket(`${base.replace("http", "ws")}/api/voice/call/${call.callId}/sound`, { origin: "https://elsewhere.example" });
    await expect(new Promise((resolve, reject) => { other.once("open", resolve).once("error", reject); })).rejects.toThrow(/40[13]/);
  });

  it("lets the phone app's page hear and be heard with its own session, and no page without one", async () => {
    const { payload } = (await post("/api/mobile/pairing", { companion: [{ url: "http://192.168.1.4:8810", kind: "lan", priority: 30 }] })).body;
    const phone = (await post("/api/mobile/redeem", { secret: payload.grant.secret, attemptId: "call-e2e-0001", device: { name: "A phone", platform: "ios" } })).body as { token: string };
    const app = { origin: "capacitor://localhost" };
    const { call, line, page } = await startCall(await createBot(), "ios", { ...app, authorization: `Bearer ${phone.token}` }, { ...app, session: phone.token });
    line.say("Hello from the call.");
    await page.hearsToTheEnd("Hello from the call.");
    page.socket.send(Buffer.alloc(320));
    await line.until(() => line.microphoneBytes === 320);
    const stranger = new WebSocket(`${base.replace("http", "ws")}/api/voice/call/${call.callId}/sound`, app);
    await expect(new Promise((resolve, reject) => { stranger.once("open", resolve).once("error", reject); })).rejects.toThrow(/40[13]/);
    expect(output).not.toContain(phone.token);
  }, 30_000);

  it("when the service breaks during a call, the page hears why and the chat keeps the call's row", async () => {
    const bot = await createBot();
    const { call, line, page } = await startCall(bot);
    line.giveUp();
    await expect.poll(() => page.of("ended"), { timeout: 5_000 }).toEqual([{ type: "ended", trouble: "service" }]);
    expect(await current()).toBeNull();
    await expect.poll(async () => (await lines(bot.threadId)).find(({ kind }) => kind === "call")?.call, { timeout: 5_000 }).toMatchObject({ callId: call.callId, endReason: "error" });
  }, 30_000);

  it("when the line drops during a call, the page hears why, the call is held, and going on with it keeps what was said before and leaves one row in the chat", async () => {
    const bot = await createBot();
    const { call, line, page, hangUp } = await startCall(bot);
    line.person("first question", { say: "First answer." });
    await page.hearsToTheEnd("First answer.");
    line.drop();
    await expect.poll(() => page.of("ended"), { timeout: 5_000 }).toEqual([{ type: "ended", trouble: "network" }]);
    expect(await current()).toMatchObject({ callId: call.callId, status: "live", paused: true });
    expect((await lines(bot.threadId)).filter(({ kind }) => kind === "call")).toEqual([]);
    const opening = service.nextCall();
    const again = await post("/api/voice/call/start", { botId: bot.id, threadId: bot.threadId, client: "desktop", callId: call.callId });
    expect(again.body).toMatchObject({ call: { callId: call.callId, status: "live" } });
    expect((await current())?.paused).toBeUndefined();
    const pageAgain = await joinSound(base, call.callId);
    (await opening).person("second question", { say: "Second answer." });
    await pageAgain.hearsToTheEnd("Second answer.");
    await hangUp();
    expect((await words(bot.threadId, call.callId)).map(({ text }) => text)).toEqual(["first question", "First answer.", "second question", "Second answer."]);
    await expect.poll(async () => (await lines(bot.threadId)).filter(({ kind }) => kind === "call").map((row) => row.call?.callId), { timeout: 5_000 }).toEqual([call.callId]);
  }, 30_000);

  it("holds the call within seconds when the caller's connection goes dead without closing", async () => {
    const { page } = await startCall(await createBot());
    page.socket.pause();
    const deadSince = Date.now();
    await expect.poll(async () => (await current())?.paused, { timeout: 40_000 }).toBe(true);
    expect((await current())!.heldAt! - deadSince).toBeLessThan(13_500);
    page.socket.terminate();
  }, 60_000);

  it("tells the page its line is alive as soon as it joins", async () => {
    const { page, hangUp } = await startCall(await createBot());
    const answered = once(page.socket, "pong");
    page.socket.ping();
    await answered;
    expect(page.of("alive")).toContainEqual({ type: "alive" });
    await hangUp();
  }, 30_000);

  it("tells a working key from a refused and an empty one, saved or pasted", async () => {
    const check = async (key?: string) => (await post("/api/voice/services/deepgram/check", key ? { key } : {})).body;
    expect(await check()).toEqual({ ok: true });
    expect(await check(REFUSED_KEY)).toMatchObject({ ok: false, reason: "refused" });
    expect(await check(STAND_IN_KEYS.empty)).toMatchObject({ ok: false, reason: "allowance" });
    expect((await post("/api/voice/services/nobody/check", {})).status).toBe(404);
  });

  it("lists its services with what they can do, and saves the choice", async () => {
    const { services } = await get("/api/voice/services");
    expect(services).toEqual(expect.arrayContaining([expect.objectContaining({ id: "deepgram" })]));
    const { voices } = await get("/api/voice/services/deepgram/voices");
    expect(voices.length).toBeGreaterThan(10);
    expect((await request("PATCH", "/api/voice/settings", { callService: "deepgram", language: "de" })).body.voice).toMatchObject({ callService: "deepgram", language: "de" });
    expect((await get("/api/config")).voice).toMatchObject({ callService: "deepgram", language: "de" });
    const bot = await createBot();
    const german = await startCall(bot);
    expect(german.line.settings!.agent.speak.provider.model).toMatch(/-de$/);
    await german.hangUp();
    expect((await request("PATCH", "/api/voice/settings", { language: "auto" })).status).toBe(200);
  }, 30_000);

  it("lets the running call follow a new voice and speed picked for its bot", async () => {
    const bot = await createBot();
    const { line, hangUp } = await startCall(bot);
    const { voices } = await get("/api/voice/services/deepgram/voices") as { voices: Array<{ id: string; languages: string[] }> };
    const picked = voices.filter(({ languages }) => languages.includes("en")).at(-1)!.id;
    expect((await request("PATCH", `/api/bots/${bot.id}`, { voices: { deepgram: picked }, voiceSpeed: "1.25" })).status).toBe(200);
    await line.until(() => line.said("UpdateSpeak").find(({ speak }) => speak.provider.model === picked && speak.provider.speed === 1.25));
    await hangUp();
  }, 30_000);

  it("gives a typed link to the bot and to the voice, and a job from the voice on top of it", async () => {
    const link = "https://example.com/spring?ref=a_b&size=2%20px#top";
    const bot = await createBot();
    const { line, page } = await startCall(bot);
    line.person("I will give you this link, can you check how it looks", { say: "Sure, send it over." });
    await page.hearsToTheEnd("send it over");
    const typed = await post(`/api/bots/${bot.id}/messages`, { text: link, sendId: "typed-on-a-call-1" });
    expect(typed.body).toMatchObject({ ok: true, message: { role: "user", text: link } });
    await line.asksToSay(link);
    await page.hearsToTheEnd("Six times seven is 42.");
    line.handsOver(`Say how the page at ${link} looks.`);
    await expect.poll(async () => (await lines(bot.threadId)).filter(({ role }) => role === "user").map(({ text, via }) => [text, via]), { timeout: 20_000 })
      .toEqual([[link, undefined], [`Say how the page at ${link} looks.`, "call"]]);
    expect((await get(`/api/search?q=${encodeURIComponent("Say how the page")}`)).hits).toEqual([]);
  }, 60_000);

  it("holds one call at a time and says which", async () => {
    const bot = await createBot();
    const { call, hangUp } = await startCall(bot, "web");
    const second = await post("/api/voice/call/start", { botId: bot.id, client: "ios" });
    expect(second).toMatchObject({ status: 409, body: { trouble: "busy", activeCall: { callId: call.callId, client: "web" } } });
    expect(await hangUp()).toMatchObject({ status: 200, body: { call: { callId: call.callId, status: "ended" } } });
  }, 30_000);

  it("ends a phone's call, and refuses it another, once the companion says it was unpaired", async () => {
    const bot = await createBot();
    const phone = { "x-tako-companion": "1", "x-tako-companion-device": "phone-e2e" };
    const { call, line } = await startCall(bot, "ios", phone);
    expect(await post("/api/voice/device-revoked", {}, { ...phone, "x-tako-companion-device": "phone-other" })).toEqual({ status: 200, body: { call: null } });
    expect(await post("/api/voice/device-revoked", {}, phone)).toMatchObject({ status: 200, body: { call: { callId: call.callId } } });
    await line.until(() => line.closed, 5_000).catch(() => expect(line.closed).toBe(true));
    expect((await post("/api/voice/call/start", { botId: bot.id, client: "ios" }, phone)).status).toBe(401);
  }, 40_000);

  it("names a finished call from what was asked on it when generated titles are on", async () => {
    const titles = async (on: boolean) => expect((await request("PATCH", "/api/config", { features: { llmThreadTitles: on } })).status).toBe(200);
    const askAndHangUp = async () => {
      const bot = await createBot();
      const { call, line, hangUp } = await startCall(bot);
      line.person("sáu lần bảy là mấy", { delegate: "Sáu nhân bảy là bao nhiêu?" });
      await line.asksToSay("42");
      await hangUp();
      return async () => (await lines(bot.threadId)).find((message) => message.call?.callId === call.callId)?.call?.title;
    };
    const untitled = await askAndHangUp();
    await titles(true);
    try {
      const titled = await askAndHangUp();
      await expect.poll(titled, { timeout: 15_000 }).toBe("Bảng cửu chương sáu");
      expect(await untitled()).toBeUndefined();
    } finally {
      await titles(false);
    }
  }, 90_000);

  it("leaves none of a call's words behind when its chat is deleted during it", async () => {
    const bot = await createBot();
    const { line, page } = await startCall(bot);
    line.person("good morning", { say: "Good morning to you." });
    await page.hearsToTheEnd("Good morning to you.");
    const folder = join(home, ".tako", "call-words", bot.threadId);
    expect(existsSync(folder)).toBe(true);
    expect((await request("DELETE", `/api/bots/${bot.id}`)).status).toBeLessThan(300);
    await expect.poll(current, { timeout: 5_000 }).toBeNull();
    expect(existsSync(folder)).toBe(false);
  }, 40_000);

  it("ends, with no row and no error, when the bot is deleted during it", async () => {
    const bot = await createBot();
    const events = await openSse(`${base}/api/events`);
    const { call } = await startCall(bot);
    expect((await request("DELETE", `/api/bots/${bot.id}`)).status).toBeLessThan(300);
    const ended = await events.until((frame) => frame.kind === "live.call" && frame.call?.callId === call.callId && frame.call?.status === "ended", 20_000);
    expect(ended.call.endReason).toBe("deleted");
    expect(events.frames.some((frame) => frame.kind === "message" && frame.message?.kind === "call")).toBe(false);
    expect(await current()).toBeNull();
    events.close();
  }, 40_000);

  it("lets no key and nothing that was said into the log, the list of messages or an answer", async () => {
    const { line, hangUp } = await startCall(await createBot());
    line.person("what is six times seven", { delegate: "Six times seven" });
    await line.asksToSay("42");
    await hangUp();
    await post("/api/voice/services/deepgram/check", { key: REFUSED_KEY });
    const traced = readFileSync(trace, "utf8");
    expect(traced).toMatch(/\+\d+ ms in FunctionCallRequest/);
    expect(output).toMatch(/\[call\] ended bot=\S+ service=deepgram client=desktop seconds=\d+ .*end=hung-up/);
    const answers = JSON.stringify([await get("/api/config"), await get("/api/voice/services"), await get("/api/voice/call")]);
    for (const key of [STAND_IN_KEYS.good, REFUSED_KEY]) for (const said of [output, traced, answers]) expect(said).not.toContain(key);
    for (const said of [output, traced]) expect(said).not.toMatch(/times seven/i);
  }, 40_000);

  it("tells a service that cannot be reached from a refused key", async () => {
    const bot = await createBot();
    await service.stop();
    expect(await post("/api/voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 502, body: { trouble: "network", service: "deepgram" } });
    expect((await post("/api/voice/services/deepgram/check", {})).body).toEqual({ ok: false, reason: "unreachable" });
  }, 40_000);
});
