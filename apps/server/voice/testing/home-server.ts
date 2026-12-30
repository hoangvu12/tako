import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { afterAll, beforeAll, expect } from "vite-plus/test";

import type { ModelChoices, VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import { removeTempDir, waitForExit } from "../../testing/cleanup.ts";
import { savedMode } from "../../testing/permission-mode.ts";
import { freePortBlock } from "../../testing/ports.ts";
import { startDictationStandIn, type DictationStandIn } from "../stand-in/dictation.ts";
import { OPENAI_MODELS_AT_NO_REAL_ADDRESS, STAND_IN_KEYS, type StandIn } from "../stand-in/call.ts";
import { startDeepgramStandIn } from "../stand-in/deepgram.ts";
import { startElevenLabsStandIn } from "../stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../stand-in/gemini.ts";
import { startOpenAiStandIn } from "../stand-in/openai.ts";
import { startXaiStandIn } from "../stand-in/xai.ts";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts"), FAKE_ACP = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
export const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\na=setup:actpass\r\n";
export const { good: key } = STAND_IN_KEYS;
export const STEERED_TURN_SETTLES_MS = 2_000, TURN_SETTLES_MS = 1_500, RESULT_ASKED_AGAIN_AND_PLAYED_MS = 7_000, CUT_VOICE_LINGERS_MS = 300, RESULT_HEARD_WITHIN_MS = 5_000;
export const COMPARISON = "The Falcon weighs less than the Heron and costs a little more.";
export const WRITTEN = "The Falcon weighs 980 g and costs 1,400 in silver. The Heron weighs 1,120 g, costs 1,300 and is not sold in silver.";
export const KEY_FACTS = "Only the Falcon comes in silver, and it is the lighter one. The rest is in the chat.";
const LEAVES_A_STEP = "Hey! I did both things. The archive is unpacked on the server and its program has been running there since noon, with the log right beside it. The game is open on the computer. One step is left: approve the login on your phone.";
export const STEP_FIRST = "Approve the login on your phone. The rest is done.";
export const SPOKEN_ONLY = "The Falcon is the lighter one.";
export const timesHeard = ({ saidAloud }: { saidAloud: readonly string[] }, result: string) => saidAloud.filter((text) => text.includes(result)).length;
export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
export const SPEEDS: Record<VoiceServiceId, string> = { deepgram: "range", gemini: "words", elevenlabs: "words", openai: "words", xai: "range" };

let child: ChildProcess;
export let elevenLabs: Awaited<ReturnType<typeof startElevenLabsStandIn>>, dictation: DictationStandIn;
export let standIns: Record<VoiceServiceId, StandIn>, openAi: Awaited<ReturnType<typeof startOpenAiStandIn>>;
export let home = "", base = "", output = "", trace = "", workIsDone = "", steers = "";

export const request = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as any };
};
export const respondingMsUntil = async (isSo: () => boolean, atMostMs: number) => {
  const stepMs = 100;
  let ms = 0;
  for (; !isSo() && ms < atMostMs; ms += stepMs) {
    await pause(stepMs);
    await request("GET", "/api/health");
  }
  return ms;
};
export const callLog = () => readFileSync(trace, "utf8").split("\n");
export const chatOf = async (threadId: string) => (await request("GET", `/api/threads/${threadId}/messages`)).body.messages as Array<{ role?: string; text?: string; via?: string; call?: { endReason?: string }; card?: { requestId?: string; answered?: string } }>;
export const openSocket = async (path: string, origin: string) => {
  const socket = new WebSocket(`${base.replace("http", "ws")}${path}`, { origin });
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve).once("error", reject); });
  return socket;
};

export const saveKeys = async () => expect((await request("PUT", "/api/config", { tts: { deepgramKey: key, geminiKey: key }, openai: { key }, xai: { key } })).status).toBe(200);
export const settle = async (patch: { dictationHears?: object | null; models?: { [Service in keyof ModelChoices]: object }; words?: string[]; pause?: string; callService?: VoiceServiceId }) => (await request("PATCH", "/api/voice/settings", patch)).body.voice;

export function onAHomeServer(): void {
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
    writeFileSync(routes, JSON.stringify({ "User: what is six times seven": "Say what six times seven is.", "User: only the ones that come in silver": "Only laptops that come in silver.", "to do or decide comes first": STEP_FIRST }));
    writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({
      tts: { key }, permissions: savedMode("full"), features: { llmThreadTitles: false },
      instances: { ...OPENAI_MODELS_AT_NO_REAL_ADDRESS, claude: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: { FAKE_CLAUDE_REPLIES: JSON.stringify(["Six times seven is 42."]), FAKE_CLAUDE_TEXT_ROUTES: routes } },
        works: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([COMPARISON]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: workIsDone, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
        } },
        leaves: { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" }, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([LEAVES_A_STEP]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: workIsDone, FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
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
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}), NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE, HOME: home, USERPROFILE: home,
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
    const traced = readFileSync(trace, "utf8");
    if (home) await removeTempDir(home);
    for (const text of [output, traced]) expect(text).not.toContain(key);
  });
}
