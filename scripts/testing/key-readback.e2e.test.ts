import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, openSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { launchVerificationServer, verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../control-tako.ts";
import { waitForExit } from "../../apps/server/testing/cleanup.ts";
import { hostTimeout } from "../../apps/server/testing/host-timeout.ts";

const view = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));
vi.mock("@/state/store", async (original) => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, useStore: () => ({ state: { ...store.initialState, config: view.config, instances: [] }, dispatch: () => {} }) };
});
const { KEY_CATALOG, savedState } = await import("@/components/organisms/keys/key-catalog");
const { KeyCatalogRow } = await import("@/components/organisms/keys/KeysPage");
const { setLocale } = await import("@/lib/i18n");

const ROOT = new URL("../..", import.meta.url);
const PREFIX: Record<string, string> = { elevenlabs: "sk_" };

let stub: Server;
let fixture: VerificationServer;
let server: ChildProcess;
const stubCalls: string[] = [];

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${fixture.info.url}${path}`, {
    method, headers: { "content-type": "application/json", origin: fixture.info.url },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

beforeAll(async () => {
  stub = createServer(async (req, res) => {
    const url = req.url ?? "";
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) raw += chunk;
    stubCalls.push(`${req.method} ${url.split("?")[0]}`);
    const reply = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url === "/gemini/interactions") {
      const input = JSON.parse(raw);
      if (req.headers["x-goog-api-key"] !== "fixture-gemini-secret" || input.generation_config.speech_config[0].voice !== "Puck") return reply(400, {});
      const wav = Buffer.alloc(46);
      wav.write("RIFF"); wav.writeUInt32LE(38, 4); wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(2, 40);
      return reply(200, { steps: [{ type: "model_output", content: [{ type: "audio", mime_type: "audio/wav", data: wav.toString("base64") }] }] });
    }
    if (url.startsWith("/eleven/voices")) return reply(200, { voices: [] });
    if (url.startsWith("/fish/model")) return reply(200, { items: [], total: 0 });
    if (url.startsWith("/deepgram/auth/token")) return reply(200, { access_token: "fixture", expires_in: 30 });
    if (url.startsWith("/cartesia/voices")) return reply(200, { data: [], has_more: false });
    if (url.startsWith("/assemblyai/transcript")) return reply(200, { transcripts: [] });
    return reply(404, { error: "not in the stand-in" });
  });
  new WebSocketServer({ server: stub, path: "/v1/realtime" }).on("connection", (ws) => ws.on("message", (data) => {
    if (JSON.parse(String(data)).type !== "response.create") return;
    ws.send(JSON.stringify({ type: "response.output_audio.delta", delta: Buffer.alloc(480, 1).toString("base64") }));
    ws.send(JSON.stringify({ type: "response.done", response: { status: "completed" } }));
  }));
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;

  fixture = await launchVerificationServer();
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const env = {
    ...verificationServerEnvironment({}, fixture.info.dataDir, Number(new URL(fixture.info.url).port)),
    TAKO_GEMINI_TTS_API: `${origin}/gemini`, TAKO_OPENAI_TTS_API: origin.replace("http", "ws"),
    TAKO_ELEVENLABS_API: `${origin}/eleven`, TAKO_FISH_AUDIO_API: `${origin}/fish`,
    TAKO_DEEPGRAM_API: `${origin}/deepgram`, TAKO_CARTESIA_API: `${origin}/cartesia`, TAKO_ASSEMBLYAI_API: `${origin}/assemblyai`,
  };
  const log = openSync(fixture.info.logPath, "a", 0o600);
  server = spawn(process.execPath, verificationServerArgs(env), { cwd: fileURLToPath(ROOT), env, stdio: ["ignore", log, log] });
  closeSync(log);
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(`${fixture.info.url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`the server with the stand-in did not start; see ${fixture.info.logPath}`);
}, hostTimeout(90_000));

afterAll(async () => {
  if (server) await waitForExit(server, { signal: "SIGTERM" });
  await fixture?.close();
  await new Promise<void>((resolve) => stub ? stub.close(() => resolve()) : resolve());
});

const saveds = KEY_CATALOG.filter((entry) => entry.target);

it("saves every kind of credential, reads it back and shows it masked to its last four, then removes it", async () => {
  setLocale("en");
  expect(saveds.map((entry) => entry.id)).toEqual([
    "openai", "anthropic", "xai", "openrouter", "mistral", "cerebras", "groq", "greenference", "meta", "deepseek", "opencodeGo", "openaiCompat",
    "elevenlabs", "geminiTts", "fishAudio", "deepgram", "cartesia", "assemblyAi", "treg",
  ]);
  for (const entry of saveds) {
    const key = `${PREFIX[entry.id] ?? "fx-"}${entry.id}-${randomBytes(6).toString("hex")}`;
    const last4 = key.slice(-4);
    const patch = (value: string) => entry.target!.patch(value, true);
    const saved = await call("PUT", "/api/config", patch(key));
    expect(saved.status, `${entry.id}: ${JSON.stringify(saved.body)}`).toBe(200);

    const config = (await call("GET", "/api/config")).body;
    expect(savedState(entry, config as never), entry.id).toEqual({ configured: true, last4 });
    expect(JSON.stringify(config), entry.id).not.toContain(key);
    view.config = config;
    const html = renderToStaticMarkup(createElement(KeyCatalogRow, { entry }));
    expect(html, entry.id).toContain(`••••••••${last4}`);
    expect(html, entry.id).toMatch(/>(Connected|Saved)</);
    expect(html, entry.id).not.toContain(key);

    expect((await call("PUT", "/api/config", patch(""))).status, `${entry.id} removed`).toBe(200);
    expect(savedState(entry, (await call("GET", "/api/config")).body as never), `${entry.id} removed`).toEqual({ configured: false });
  }
  expect(stubCalls).toEqual(expect.arrayContaining([
    "GET /eleven/voices", "GET /fish/model",
  ]));
}, hostTimeout(180_000));

it("configures Gemini speech and synthesizes WAV through the isolated server", async () => {
  expect((await call("PUT", "/api/config", { tts: { provider: "gemini", geminiKey: "fixture-gemini-secret", voice: "Kore" } })).status).toBe(200);
  const status = (await call("GET", "/api/config")).body;
  expect(status.tts).toMatchObject({ provider: "gemini", configured: true, ready: true, model: "gemini-3.8-flash-lite-tts" });
  expect(JSON.stringify(status)).not.toContain("fixture-gemini-secret");
  expect((await call("POST", "/api/tts/prepare", { text: "Hello", voiceId: "invalid" })).body.ready).toBe(false);
  expect((await call("POST", "/api/tts/prepare", { text: "Hello", voiceId: "" })).body.ready).toBe(true);
  expect((await call("PUT", "/api/config", { tts: { voice: "invalid" } })).body.tts).toMatchObject({ configured: true, ready: false });
  expect((await call("POST", "/api/tts/prepare", { text: "Hello" })).body.ready).toBe(false);
  expect((await call("POST", "/api/tts/prepare", { text: "Hello", voiceId: "Puck" })).body.ready).toBe(true);
  expect((await call("PUT", "/api/config", { tts: { voice: "Kore" } })).status).toBe(200);
  expect((await call("GET", "/api/tts/voices")).body.voices).toEqual(expect.arrayContaining([{ id: "Puck", label: "Puck", description: "Upbeat" }]));
  const response = await fetch(`${fixture.info.url}/api/tts/speak`, { method: "POST", headers: { "content-type": "application/json", origin: fixture.info.url }, body: JSON.stringify({ text: "Hello from the fixture", voiceId: "Puck" }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("audio/wav");
  expect(Buffer.from(await response.arrayBuffer()).toString("ascii", 0, 4)).toBe("RIFF");
  expect((await call("PUT", "/api/config", { tts: { provider: "chatterbox", model: "fixture-local-model" } })).status).toBe(200);
  expect((await call("PUT", "/api/config", { tts: { provider: "gemini" } })).body.tts).toMatchObject({ voice: "", model: "gemini-3.8-flash-lite-tts" });
  console.log(JSON.stringify({ geminiSpeech: "passed", fixture: fixture.info }));
});

it("reads aloud with OpenAI through the isolated server, also for a bot whose saved voice OpenAI no longer has", async () => {
  expect((await call("PUT", "/api/config", { openai: { key: "fixture-openai-secret" }, tts: { provider: "openai", voice: "nova" } })).body.tts).toMatchObject({ provider: "openai", configured: true, ready: true });
  expect((await call("GET", "/api/tts/voices")).body.voices).toContainEqual({ id: "coral", label: "Coral", standsInFor: ["nova"] });
  const response = await fetch(`${fixture.info.url}/api/tts/speak`, { method: "POST", headers: { "content-type": "application/json", origin: fixture.info.url }, body: JSON.stringify({ text: "Hello from the fixture" }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("audio/wav");
  expect(Buffer.from(await response.arrayBuffer()).subarray(44)).toEqual(Buffer.alloc(480, 1));
});
