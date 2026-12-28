import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import type { CallVoiceOnDevice, Mix, VoicePresets } from "../../../packages/shared/voice-presets.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { openSse } from "../testing/sse.ts";
import { STAND_IN_KEYS } from "./stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "./stand-in/dictation.ts";
import { joinSound } from "./stand-in/page.ts";
import { startVoiceFilesStandIn } from "./stand-in/voice-files.ts";

const FAKE_CLAUDE = fileURLToPath(new URL("../testing/fake-claude-cli.ts", import.meta.url));
const SERVER = fileURLToPath(new URL("../testing/server-with-stand-in-voice-files.ts", import.meta.url));
const FRAME_MS = 20;
const LOUD = Buffer.from(Int16Array.from({ length: FRAME_MS * 16 }, (_, at) => Math.sin(at / 8) * 9_000).buffer), QUIET = Buffer.alloc(FRAME_MS * 32);
const MINE: Mix = { hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId: "voice", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: "local" } };

interface Bot { id: string; threadId: string }

describe.skipIf(process.platform === "win32")("a preset of the person's own on two computers", () => {
  let files: Awaited<ReturnType<typeof startVoiceFilesStandIn>>, hearing: DictationStandIn;
  let linked: LinkedServers, here: LinkedServer, there: LinkedServer;
  let nova: Bot, quill: Bot;
  let folder = "", entryBefore: string | undefined;

  const api = async <Body = any>(server: LinkedServer, method: string, path: string, body?: unknown): Promise<{ status: number; body: Body }> => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as Body };
  };
  const presets = async (server: LinkedServer) => (await api<VoicePresets>(server, "GET", "voice/presets")).body;
  const eventually = <T>(look: () => T) => expect.poll(look, { timeout: 20_000, interval: 100 });
  const callVoice = async (method: "GET" | "POST" | "DELETE", { threadId }: Bot) => (await api<CallVoiceOnDevice>(here, method, `threads/${threadId}/call-voice`)).body;
  const sampleFrom = ({ threadId }: Bot) => fetch(`${here.url}/api/threads/${threadId}/voice-sample`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voice: "af_heart" }) });
  const start = ({ id, threadId }: Bot) => api(here, "POST", "voice/call/start", { botId: id, threadId, client: "desktop" });
  const thinkerTriesAFunction = () => writeFileSync(join(folder, "tools.json"), JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }]));
  const thinkerOnlyTalks = () => rmSync(join(folder, "tools.json"));

  const hearsAnAnswerFrom = async (bot: Bot) => {
    thinkerTriesAFunction();
    const started = await start(bot);
    expect(started, JSON.stringify(started.body)).toMatchObject({ status: 201 });
    thinkerOnlyTalks();
    const { callId } = started.body.call, page = await joinSound(here.url, callId);
    let isLoud = true;
    const microphone = setInterval(() => page.socket.send(isLoud ? LOUD : QUIET), FRAME_MS);
    try {
      hearing.script.push("how are you");
      await new Promise((resolve) => setTimeout(resolve, 600));
      isLoud = false;
      await page.hearsToTheEnd("I am fine.");
      expect(page.soundBytes()).toBeGreaterThan(0);
    } finally {
      clearInterval(microphone);
      await api(here, "POST", "voice/call/end", { callId });
    }
  };

  beforeAll(async () => {
    chmodSync(FAKE_CLAUDE, 0o755);
    folder = mkdtempSync(join(tmpdir(), "tako-presets-elsewhere-"));
    thinkerTriesAFunction();
    [files, hearing] = await Promise.all([startVoiceFilesStandIn(), startDictationStandIn()]);
    entryBefore = process.env.TAKO_TEST_SERVER_ENTRY;
    process.env.TAKO_TEST_SERVER_ENTRY = SERVER;
    const claude = { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" } };
    linked = await launchLinkedServers(["Studio PC", "Workshop PC"], {
      env: { ...files.env, TAKO_DICTATION_API: hearing.url, TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good, TAKO_NO_TEST_BOTS: "1" },
      instances: {
        claude,
        voice: { ...claude, environment: { FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_REPLIES: JSON.stringify(["I am fine. Thank you."]), FAKE_CLAUDE_MCP_TOOLS_FILE: join(folder, "tools.json"), FAKE_CLAUDE_MCP_REPLY: "1" } },
      },
    });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
    await api(here, "PUT", "home", { home: here.id });
    nova = (await api(here, "POST", "bots", { name: "Nova" })).body.bot;
    quill = (await api(there, "POST", "bots", { name: "Quill" })).body.bot;
    await vi.waitFor(async () => expect((await api(here, "GET", "bots?messages=0")).body.bots.map(({ id }: Bot) => id)).toContain(quill.id), { timeout: 45_000, interval: 250 });
  }, 120_000);

  afterAll(async () => {
    await linked?.close();
    if (entryBefore === undefined) delete process.env.TAKO_TEST_SERVER_ENTRY; else process.env.TAKO_TEST_SERVER_ENTRY = entryBefore;
    await Promise.all([files?.stop(), hearing?.stop()]);
    if (folder) await removeTempDir(folder);
  }, 60_000);

  it("is on the other computer once saved, renamed, put in use or deleted, and an open page there is told each time", async () => {
    const page = await openSse(`${there.url}/api/events`);
    const told = () => page.frames.filter(({ kind }) => kind === "config").length;
    const changes = async (change: () => Promise<{ status: number }>, look: (read: VoicePresets) => unknown, becomes: unknown) => {
      const before = told();
      expect((await change()).status).toBeLessThan(300);
      await eventually(async () => look(await presets(there))).toEqual(becomes);
      await eventually(told).toBeGreaterThan(before);
    };
    const names = ({ own }: VoicePresets) => own.map(({ name }) => name);
    let id = "";
    await changes(async () => {
      const added = await api(here, "POST", "voice/presets", { name: "Evenings", parts: MINE });
      id = added.body.id;
      return added;
    }, names, ["Evenings"]);
    expect((await presets(there)).own[0]!.parts).toEqual(MINE);
    await changes(() => api(here, "PATCH", `voice/presets/${id}`, { name: "Quiet evenings" }), names, ["Quiet evenings"]);
    await changes(() => api(here, "PUT", "voice/presets/in-use", { id }), ({ inUse }) => inUse, id);
    page.close();

    expect((await api(there, "PATCH", `voice/presets/${id}`, { name: "Late calls" })).status).toBe(200);
    await eventually(async () => names(await presets(here))).toEqual(["Late calls"]);
    expect((await api(there, "DELETE", `voice/presets/${id}`)).status).toBe(200);
    await eventually(async () => { const { own, inUse } = await presets(here); return { own, isInUse: inUse === id }; }).toEqual({ own: [], isInUse: false });
  }, 120_000);

  it("holds no call with a bot whose computer lacks the voice, downloads it there when asked, and then speaks", async () => {
    const { id } = (await api(here, "POST", "voice/presets", { name: "Evenings", parts: MINE })).body;
    await api(here, "PUT", "voice/presets/in-use", { id });
    await eventually(async () => (await presets(there)).inUse).toBe(id);

    expect(await start(quill)).toMatchObject({ status: 409, body: { trouble: "nothing-set-up", need: { kind: "download", model: "kokoro" }, device: "Workshop PC" } });
    const missing = await callVoice("GET", quill);
    expect(missing).toMatchObject({ device: "Workshop PC", phase: "missing", received: 0 });
    expect(missing).not.toHaveProperty("canSaySamples");
    expect((await sampleFrom(quill)).status).toBe(409);
    expect(files.asked, "nothing downloads by itself").toEqual([]);

    files.holdHalfWay();
    expect(await callVoice("POST", quill)).toMatchObject({ device: "Workshop PC", phase: "downloading", bytes: missing.bytes });
    await eventually(async () => (await callVoice("GET", quill)).received).toBeGreaterThan(0);
    expect(await callVoice("GET", nova), "the computer the person is at downloads nothing").toMatchObject({ device: "Studio PC", phase: "missing", received: 0 });
    expect((await start(quill)).body).toMatchObject({ need: { kind: "download", isRunning: true } });
    expect(await callVoice("DELETE", quill)).toMatchObject({ phase: "missing", received: 0 });

    expect(await callVoice("POST", quill)).toMatchObject({ phase: "downloading" });
    files.letGo();
    await eventually(() => callVoice("GET", quill)).toEqual({ device: "Workshop PC", phase: "ready", received: missing.bytes, bytes: missing.bytes, canSaySamples: true });
    const sample = await sampleFrom(quill);
    expect([sample.status, sample.headers.get("content-type"), (await sample.arrayBuffer()).byteLength]).toEqual([200, "audio/wav", 44 + 2 * 12_000]);
    expect(await callVoice("GET", nova)).not.toHaveProperty("canSaySamples");
    expect((await sampleFrom(nova)).status, "the computer the person is at lacks the files").toBe(409);

    await hearsAnAnswerFrom(quill);
  }, 120_000);

  it("offers the same download for the built-in preset On this computer, and then holds the call there", async () => {
    await api(there, "PATCH", "config", { defaultModelSelection: { instanceId: "voice", model: "claude-haiku-5-5" } });
    expect((await api(here, "PUT", "voice/presets/in-use", { id: "computer" })).body.inUse).toBe("computer");
    await eventually(async () => (await presets(there)).inUse).toBe("computer");
    expect(await start(quill)).toMatchObject({ status: 409, body: { trouble: "nothing-set-up", need: { kind: "download", model: "moonshine" }, device: "Workshop PC" } });
    expect(await callVoice("GET", quill)).toMatchObject({ device: "Workshop PC", phase: "unfinished" });
    await callVoice("POST", quill);
    await eventually(() => callVoice("GET", quill)).toMatchObject({ device: "Workshop PC", phase: "ready" });
    await hearsAnAnswerFrom(quill);
  }, 120_000);

  it("names the bot's computer and the preset's AI when that AI is not set up there", async () => {
    const ghost: Mix = { ...MINE, thinks: { by: "tako", pick: { instanceId: "gone", engine: "codex", model: "gpt-gone" } } };
    const { id } = (await api(here, "POST", "voice/presets", { name: "With Codex", parts: ghost })).body;
    expect((await api(here, "PUT", "voice/presets/in-use", { id })).status).toBe(200);
    await eventually(async () => (await presets(there)).inUse).toBe(id);
    expect((await start(quill)).body).toMatchObject({ need: { kind: "engine", why: "ai-not-ready", notReady: { engine: "codex", lacks: "setup" } }, device: "Workshop PC" });
  }, 60_000);
});
