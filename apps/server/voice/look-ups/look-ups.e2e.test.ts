import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import type { WireBot, WireMessage } from "../../../../packages/shared/wire.ts";
import { startFakeTelegram, type FakeTelegram } from "../../testing/fake-telegram.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../../testing/linked-servers.ts";
import { soon } from "../../testing/scripted-bots.ts";
import { STAND_IN_KEYS, type StandIn } from "../stand-in/call.ts";
import { startDeepgramStandIn } from "../stand-in/deepgram.ts";
import { startElevenLabsStandIn } from "../stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../stand-in/gemini.ts";
import { joinSound } from "../stand-in/page.ts";
import { startXaiStandIn } from "../stand-in/xai.ts";
import type { PastLines } from "./contract.ts";

const FAKE_CLAUDE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "testing", "fake-claude-cli.ts");
const TELEGRAM_TOKEN = `7000001:AAH${"x".repeat(32)}`;
const OWNER = { id: 501, first_name: "Sid" }, FRIEND = { id: 502, first_name: "Robin" };
const GROUP = { id: -100200, type: "supergroup", title: "Book club" };
const HANDLE = "@nova_test_bot";
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type Service = Exclude<VoiceServiceId, "openai">;

const AFTER_CALL_TURN = "the voice call with the user has ended";

function engine(toolCallsFile: string, reply: string, file: string, command: string) {
  writeFileSync(toolCallsFile, JSON.stringify([
    { name: "Edit", input: { file_path: `/work/${file}`, old_string: "const price = 10;", new_string: "const price = 12;" }, ok: true, output: "done", unless: AFTER_CALL_TURN },
    { name: "Bash", input: { command }, ok: false, output: "Exit code 1\n2 passed, 1 failed", unless: AFTER_CALL_TURN },
  ]));
  return {
    driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" },
    environment: { FAKE_CLAUDE_VERSION: "2.1.284", FAKE_CLAUDE_REPLIES: JSON.stringify([reply, reply, reply]), FAKE_CLAUDE_TOOL_CALLS_FILE: toolCallsFile },
  };
}

describe.skipIf(process.platform === "win32")("what the voice looks up on a call", () => {
  let linked: LinkedServers, server: LinkedServer, telegram: FakeTelegram, web: Server, keys = "";
  let standIns: Record<Service, StandIn>;
  let pepper: WireBot, other: WireBot, group = "";

  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => ({})) as any };
  };
  const bots = async () => (await api("GET", "bots?messages=0")).body.bots as WireBot[];
  const messages = async (threadId: string) => (await api("GET", `threads/${threadId}/messages?limit=100`)).body.messages as WireMessage[];
  const settled = (bot: WireBot) => soon(async () => (await bots()).find(({ id }) => id === bot.id)!.tasks!.some(({ busy }) => busy)).toEqual(false);
  const make = async (name: string, instanceId: string, text: string) => {
    const { bot } = (await api("POST", "bots", { name })).body as { bot: WireBot };
    expect((await api("PATCH", `bots/${bot.id}`, { modelSelection: { instanceId, model: "claude-fake" } })).status).toBe(200);
    expect((await api("POST", `bots/${bot.id}/messages`, { text, sendId: randomUUID() })).status).toBeLessThan(300);
    await soon(async () => (await messages(bot.threadId)).some(({ role, kind }) => role === "bot" && kind === "text")).toEqual(true);
    await settled(bot);
    return bot;
  };
  const noteAfterCallIsRead = async () => {
    await soon(async () => (await messages(pepper.threadId)).at(-1)!.kind).toEqual("digest");
    await settled(pepper);
  };
  const talk = async (id: Service, threadId = pepper.threadId) => {
    expect((await api("PATCH", "voice/settings", { callService: id })).status).toBe(200);
    const opening = standIns[id].nextCall(), started = await api("POST", "voice/call/start", { botId: pepper.id, threadId, client: "desktop" });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    const { callId } = started.body.call, page = await joinSound(server.url, callId), remote = await opening;
    return { remote, page, hangUp: async () => {
      await api("POST", "voice/call/end", { callId });
      page.socket.close();
      if (threadId !== group) await noteAfterCallIsRead();
    } };
  };
  const mentions = async (threadId: string, words: string) => {
    const { remote, page, hangUp } = await talk("deepgram", threadId);
    remote.person(words, { say: "Noted." });
    await soon(() => page.of("words").some(({ who, final }) => who === "bot" && final)).toEqual(true);
    await hangUp();
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    keys = mkdtempSync(join(tmpdir(), "tako-look-ups-key-"));
    telegram = await startFakeTelegram({ token: TELEGRAM_TOKEN });
    web = createServer((request, response) => {
      request.resume();
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(request.url === "/catalog/endpoints/perplexity.web.search.fast"
        ? { endpoint: { id: "perplexity.web.search.fast", method: "POST" } }
        : { results: [{ title: "Island boats", url: "https://example.com/boats", snippet: "Boats leave from pier 7" }] }));
    });
    await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
    standIns = { deepgram: await startDeepgramStandIn(), gemini: await startGeminiStandIn(), elevenlabs: await startElevenLabsStandIn(), xai: await startXaiStandIn() };
    linked = await launchLinkedServers(["desktop-d"], {
      env: { ...Object.assign({}, ...Object.values(standIns).map(({ env }) => env)), TAKO_TELEGRAM_API_URL: telegram.origin, TAKO_TREG_URL: `http://127.0.0.1:${(web.address() as AddressInfo).port}`, TAKO_TELEGRAM_POLL_SECONDS: "1", TAKO_SAVED_SECRETS_KEY_FILE: join(keys, "saved-secrets.key"), TAKO_TTS_KEY: STAND_IN_KEYS.good, TAKO_NO_TEST_BOTS: "1" },
      instances: { own: engine(join(keys, "own-tools.json"), "The zeppelin ticket costs 40 euros.", "shop/prices.ts", "pnpm test"), others: engine(join(keys, "others-tools.json"), "The zeppelin hangar is rented.", "hangar/rent.ts", "make hangar") },
    });
    [server] = linked.servers as [LinkedServer];
    expect((await api("PUT", "config", { tts: { deepgramKey: STAND_IN_KEYS.good, geminiKey: STAND_IN_KEYS.good }, xai: { key: STAND_IN_KEYS.good }, treg: { key: "stand-in-treg-key" } })).status).toBe(200);
    expect((await api("PUT", "voice/elevenlabs/agent", { whose: "tako" })).body).toMatchObject({ agent: { whose: "tako" } });
    pepper = await make("Pepper", "own", "What does the zeppelin ticket cost?");
    other = await make("Basil", "others", "Is the zeppelin hangar rented?");
    const saved = await fetch(`${server.url}/api/bots/${pepper.id}/library/facts`, {
      method: "POST", headers: { "content-type": "application/json", origin: server.url, "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ type: "behavior", fact: "Mira wants a lemon cake on 4 May" }),
    });
    expect(saved.status).toBe(200);

    const connected = await api("PUT", `bots/${pepper.id}/messengers/telegram`, { token: TELEGRAM_TOKEN });
    expect(connected.status, JSON.stringify(connected.body)).toBe(200);
    telegram.message({ from: OWNER, text: `/start ${connected.body.pairCode}`, entities: [{ type: "bot_command", offset: 0, length: 6 }] });
    await soon(() => telegram.sent().length > 0).toEqual(true);
    telegram.added({ from: FRIEND, chat: GROUP });
    await soon(async () => (await api("GET", `bots/${pepper.id}/messengers/telegram`)).body.waiting.length).toEqual(1);
    expect((await api("POST", `bots/${pepper.id}/messengers/telegram/allowed`, { id: String(GROUP.id) })).body).toMatchObject({ waiting: [] });
    telegram.message({ from: FRIEND, chat: GROUP, text: `${HANDLE} the zeppelin surprise party is on Friday`, entities: [{ type: "mention", offset: 0, length: HANDLE.length }] });
    const groupChat = async () => (await bots()).find(({ id }) => id === pepper.id)!.tasks!.find(({ chatGroup }) => chatGroup)?.threadId;
    await soon(async () => Boolean(await groupChat())).toEqual(true);
    group = (await groupChat())!;
    await soon(async () => (await messages(group)).some(({ role, kind }) => role === "bot" && kind === "text")).toEqual(true);
    await settled(pepper);

    await mentions(pepper.threadId, "the zeppelin leaves at noon");
    await mentions(group, "the zeppelin cake is chocolate");
  }, 180_000);

  afterAll(async () => {
    await linked?.close();
    await telegram?.close();
    web?.close();
    await Promise.all(Object.values(standIns ?? {}).map((one) => one.stop()));
    if (keys) rmSync(keys, { recursive: true, force: true });
  }, 60_000);

  it.each(["deepgram", "gemini", "elevenlabs", "xai"] as const)("is answered through %s from what the computer knows, without waking the bot, and the voice can stay silent", async (id) => {
    const { remote, hangUp } = await talk(id);
    const before = (await messages(pepper.threadId)).length;
    try {
      const scene: string[] = [];
      const asks = async (words: string, name: string, args: object = {}) => {
        remote.person(words);
        const answer = await remote.looksUp(name, args);
        scene.push(`person: ${words}`, `voice calls ${name} ${JSON.stringify(args)}`, `app answers: ${answer}`);
        await expect.poll(() => remote.talking, { timeout: 10_000 }).toBe(false);
        return answer;
      };
      expect(await asks("how is it going", "check_on_work")).toMatch(/^This chat: not working right now\.[^]*Last step, .*ran pnpm test \(failed\)[^]*No result has come back on this call yet\./);
      expect(await asks("what did you write me", "session_search", { thread_id: pepper.threadId, before: "end" })).toContain("The zeppelin ticket costs 40 euros.");
      expect(await asks("did the tests pass", "look_at_commands", { words: "test" })).toMatch(/^pnpm test\n  started .*failed, exit code 1\. It printed last:\n2 passed, 1 failed$/);
      expect(await asks("what did you change", "look_at_edits")).toMatch(/prices\.ts: lines added 1, removed 1[^]*- const price = 10;\n\+ const price = 12;$/);
      const { found } = JSON.parse(await asks("when does it leave", "look_in_earlier_calls", { words: "zeppelin" })) as PastLines;
      expect(found.map(({ words }) => words)).toContain("the zeppelin leaves at noon");

      const said = remote.saidAloud.length;
      remote.person("Sam, can you close the door please");
      await remote.keepsQuiet();
      await pause(1_500);
      expect(remote.saidAloud.length - said).toBe(0);
      scene.push("person: Sam, can you close the door please", "voice: (stays silent)");
      expect((await messages(pepper.threadId)).length).toBe(before);
      expect((await bots()).find(({ id: one }) => one === pepper.id)!.busy ?? false).toBe(false);
      if (process.env.TAKO_SHOW_SCENES) console.log(`== ${id}\n${scene.join("\n")}`);
    } finally {
      await hangUp();
    }
  }, 90_000);

  it.each(["deepgram", "gemini", "elevenlabs", "xai"] as const)("reaches another bot, a saved fact and the web through %s, several at once, and wakes nobody", async (id) => {
    const { remote, hangUp } = await talk(id);
    const before = (await messages(pepper.threadId)).length;
    try {
      remote.person("does the baker know when Mira wants her cake, and where do the boats leave");
      const [bots, chats, fact, web] = await Promise.all([
        remote.looksUp("list_bots"),
        remote.looksUp("session_search", { query: "zeppelin hangar", bot: "Basil" }),
        remote.looksUp("recall_memory", { query: "Mira cake" }),
        remote.looksUp("web_search_many", { queries: ["boats to the island"] }),
      ]);
      expect(bots).toContain("Basil");
      expect(chats).toMatch(/@Basil's chats:[^]*zeppelin.*hangar.*is rented/);
      expect(fact).toContain("Mira wants a lemon cake on 4 May");
      expect(web).toContain("Boats leave from pier 7");
      expect((await messages(pepper.threadId)).length).toBe(before);
    } finally {
      await hangUp();
    }
  }, 60_000);

  it("refuses the voice a tool that does something, and nothing happens", async () => {
    const { remote, hangUp } = await talk("deepgram");
    const now = async () => [(await bots()).map(({ name, tasks }) => [name, tasks!.length]), (await messages(pepper.threadId)).length, (await messages(other.threadId)).length];
    const before = await now();
    try {
      for (const [name, args] of [["send_message", { text: "hello" }], ["create_bot", { name: "Rex" }], ["memory_update", { type: "user_profile", action: "write", content: "likes tea" }], ["coordinate_bots", { tasks: [{ bot_id: other.id, task: "Sell the hangar" }] }], ["EMAIL_SEND_MESSAGE", { to: ["a@example.com"], subject: "s", text: "t" }]] as const) {
        remote.person("do it yourself");
        expect(await remote.looksUp(name, args)).toContain("goes to delegate");
      }
      expect(await now()).toEqual(before);
    } finally {
      await hangUp();
    }
  }, 60_000);

  it("never shows a group's chat, nor in its own work what another bot did", async () => {
    const { remote, hangUp } = await talk("deepgram");
    const looksUp = (name: string, args: object = {}) => {
      remote.person("and what about this");
      return remote.looksUp(name, args);
    };
    try {
      expect((JSON.parse(await looksUp("look_in_earlier_calls", { words: "zeppelin" })) as PastLines).found.map(({ words }) => words)).toEqual(["the zeppelin leaves at noon"]);
      for (const words of ["surprise party", "cake chocolate"]) expect(await looksUp("session_search", { query: words })).not.toMatch(/surprise party is on Friday|cake is chocolate/);
      expect(await looksUp("session_search", { thread_id: group })).not.toMatch(/surprise|cake/);
      expect((await messages(group)).some(({ tool }) => tool?.name === "Bash")).toBe(true);
      const seen = [await looksUp("check_on_work"), await looksUp("look_at_commands"), await looksUp("look_at_edits")];
      expect(seen.join("\n")).not.toMatch(/hangar|party|Book club|cake/);
      expect(seen[1]!.match(/^pnpm test$/gm)).toHaveLength(1);
      expect(seen[2]).toContain("prices.ts: lines added 1, removed 1,");
    } finally {
      await hangUp();
    }
  }, 60_000);

  it("sees nothing but the group's own work and calls on a call held there", async () => {
    const { remote, hangUp } = await talk("deepgram", group);
    try {
      const { found } = JSON.parse(await remote.looksUp("look_in_earlier_calls", { words: "zeppelin" })) as PastLines;
      expect(found.map(({ words }) => words)).toEqual(["the zeppelin cake is chocolate"]);
      expect(await remote.looksUp("session_search", { query: "zeppelin" })).toContain("Nothing was done");
      expect(await remote.looksUp("recall_memory", { query: "Mira" })).toContain("Nothing was done");
      expect(await remote.looksUp("check_on_work")).toMatch(/^This chat: not working right now\./);
      remote.person("go on");
      expect((await remote.looksUp("look_at_commands")).match(/^pnpm test$/gm)).toHaveLength(1);
      expect(await remote.looksUp("look_at_edits")).toContain("prices.ts: lines added 1, removed 1,");
    } finally {
      await hangUp();
    }
  }, 60_000);
});
