import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import type { DictationFrame } from "../../../packages/shared/voice-dictation.ts";
import type { VoicePresets, WirePreset } from "../../../packages/shared/voice-presets.ts";
import { removeTempDir, waitForExit } from "../testing/cleanup.ts";
import { freePortBlock } from "../testing/ports.ts";
import { OPENAI_MODELS_AT_NO_REAL_ADDRESS, STAND_IN_KEYS } from "./stand-in/call.ts";
import { startDictationStandIn, type DictationStandIn } from "./stand-in/dictation.ts";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const { good: key } = STAND_IN_KEYS;

describe.skipIf(process.platform === "win32")("what dictation hears through", () => {
  let child: ChildProcess, heard: DictationStandIn, home = "", base = "", output = "", preset = "";

  const request = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json().catch(() => null) as any };
  };
  const voice = async () => (await request("GET", "/api/config")).body.voice as { dictationHears: unknown; dictationThrough: string | null };
  const row = async () => ((await request("GET", "/api/voice/presets")).body as VoicePresets).dictation;
  const pick = (dictationHears: unknown) => request("PATCH", "/api/voice/settings", { dictationHears });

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
    page.send(Buffer.alloc(16_000));
    await expect.poll(() => frames.some(({ type }) => type === "words" || type === "failed"), { timeout: 10_000 }).toBe(true);
    if (frames.at(-1)!.type !== "failed") page.send(JSON.stringify({ type: "finish" }));
    await expect.poll(() => frames.at(-1)!.type, { timeout: 10_000 }).toMatch(/done|failed/);
    return frames.at(-1)!;
  }
  const askedOf = () => { const last = heard.asked.at(-1)!; return { service: last.service as string, model: (last.query as URLSearchParams).get("model") ?? (last.query as URLSearchParams).get("model_id") }; };

  beforeAll(async () => {
    heard = await startDictationStandIn();
    home = mkdtempSync(join(tmpdir(), "tako-dictation-hears-"));
    mkdirSync(join(home, ".tako"));
    chmodSync(FAKE_CLAUDE, 0o755);
    const functions = join(home, "functions.json");
    writeFileSync(functions, JSON.stringify([{ server: "tako_voice_call", tool: "keep_quiet", arguments: {} }]));
    writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({
      tts: { key, deepgramKey: key, geminiKey: key }, openai: { key }, features: { llmThreadTitles: false },
      instances: {
        claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_VERSION: "2.1.257", FAKE_CLAUDE_REPLIES: JSON.stringify(["I am fine."]), FAKE_CLAUDE_MCP_TOOLS_FILE: functions, FAKE_CLAUDE_MCP_REPLY: "1" } },
        ...OPENAI_MODELS_AT_NO_REAL_ADDRESS,
      },
    }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, "..", ".."), stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}), HOME: home, USERPROFILE: home, TAKO_DICTATION_API: heard.url, TAKO_VOICE_MODELS_DIR: join(home, "voice"),
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1), TAKO_DISABLE_MODEL_CATALOG_FETCH: "1", TAKO_DEV_TRUST_LOCAL_BROWSER: "1", TAKO_NO_TEST_BOTS: "1",
      },
    });
    for (const stream of [child.stdout!, child.stderr!]) stream.on("data", (chunk) => (output += chunk));
    for (const deadline = Date.now() + 90_000; !await fetch(`${base}/api/health`).then(({ ok }) => ok, () => false);) {
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`the server never came up. output:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const saved = await request("POST", "/api/voice/presets", { name: "Daily calls", parts: { hears: { from: "deepgram" }, thinks: { by: "tako", pick: { instanceId: "claude", engine: "claudeAgent", model: "claude-haiku-5-5" } }, speaks: { from: "elevenlabs" } } });
    expect(saved).toEqual({ status: 201, body: expect.objectContaining({ name: "Daily calls" }) });
    preset = (saved.body as WirePreset).id;
    expect(await request("PUT", "/api/voice/presets/in-use", { id: preset })).toEqual({ status: 200, body: expect.anything() });
  }, 120_000);

  afterAll(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    await heard?.stop();
    if (home) await removeTempDir(home);
  });

  it("is what hears on calls until dictation has a pick of its own, and follows when calls change", async () => {
    expect(await voice()).toMatchObject({ dictationHears: null, dictationThrough: "deepgram" });
    expect(await dictate("The ferry leaves at nine.")).toEqual({ type: "done", text: "The ferry leaves at nine." });
    expect(askedOf().service).toBe("deepgram");

    expect((await request("PATCH", `/api/voice/presets/${preset}`, { parts: { hears: { from: "elevenlabs" } } })).status).toBe(200);
    expect(await voice()).toMatchObject({ dictationHears: null, dictationThrough: "elevenlabs" });
    expect(await row()).toMatchObject({ now: { hears: { from: "elevenlabs" }, needs: [] } });
    expect(await dictate("Bring the blue folder.")).toEqual({ type: "done", text: "Bring the blue folder." });
    expect(askedOf().service).toBe("elevenlabs");
  }, 60_000);

  it("is its own pick, with that pick's model, whatever hears on calls", async () => {
    expect((await pick({ from: "deepgram", model: "nova-2-general" })).status).toBe(200);
    expect(await voice()).toMatchObject({ dictationHears: { from: "deepgram", model: "nova-2-general" }, dictationThrough: "deepgram" });
    expect(await dictate("Two tickets, please.")).toEqual({ type: "done", text: "Two tickets, please." });
    expect(askedOf()).toEqual({ service: "deepgram", model: "nova-2-general" });
    expect((await row()).callsHear).toEqual({ from: "elevenlabs", name: (await row()).offers.find(({ from }) => from === "elevenlabs")!.recommended.name });
    expect((await pick(null)).status).toBe(200);
  }, 60_000);

  it("goes on writing when a live voice takes the calls, through what it heard with until then, and keeps that pick back on a mix", async () => {
    expect((await request("PUT", "/api/voice/presets/in-use", { id: "gemini" })).status).toBe(200);
    expect(await voice()).toMatchObject({ dictationHears: { from: "elevenlabs" }, dictationThrough: "elevenlabs" });
    expect(await dictate("Still here.")).toEqual({ type: "done", text: "Still here." });
    expect(askedOf().service).toBe("elevenlabs");

    expect(await request("PUT", "/api/voice/presets/in-use", { id: preset })).toMatchObject({ status: 200 });
    expect(await voice()).toMatchObject({ dictationHears: { from: "elevenlabs" }, dictationThrough: "elevenlabs" });
    expect((await pick(null)).status).toBe(200);
  }, 60_000);

  it("says which key is missing and refuses the take when the part it follows has none", async () => {
    expect((await request("PATCH", `/api/voice/presets/${preset}`, { parts: { hears: { from: "groq" } } })).status).toBe(200);
    expect(await row()).toMatchObject({ now: { hears: { from: "groq" }, needs: [{ kind: "key", service: "groq" }] } });
    expect(await dictate("No key for this.")).toEqual({ type: "failed", why: "no-key" });
    heard.script.length = 0;
  }, 60_000);

  it("has nothing to hear with when a live voice takes the calls and nothing was ready, unless that voice's service can hear itself", async () => {
    expect((await request("PUT", "/api/voice/presets/in-use", { id: "gemini" })).status).toBe(200);
    expect(await voice()).toMatchObject({ dictationHears: null, dictationThrough: null });
    expect((await row()).now).toBeNull();
    expect(await dictate("Nobody hears this.")).toBe(409);
    heard.script.length = 0;

    expect(await request("PUT", "/api/voice/presets/in-use", { id: preset })).toMatchObject({ status: 200 });
    expect((await request("PUT", "/api/voice/presets/in-use", { id: "openai" })).status).toBe(200);
    expect(await voice()).toMatchObject({ dictationHears: { from: "openai" }, dictationThrough: "openai" });
    expect(await dictate("Heard by the same service.")).toEqual({ type: "done", text: "Heard by the same service." });
    expect(askedOf().service).toBe("openai");
  }, 60_000);
});
