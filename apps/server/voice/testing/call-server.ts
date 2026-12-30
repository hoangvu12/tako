import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, expect } from "vite-plus/test";

import type { CallStart, CallTurn } from "../../../../packages/shared/voice-call.ts";
import type { LiveCallState, LiveClient } from "../../../../packages/shared/wire.ts";
import { removeTempDir, waitForExit } from "../../testing/cleanup.ts";
import { savedMode } from "../../testing/permission-mode.ts";
import { freePortBlock } from "../../testing/ports.ts";
import { STAND_IN_KEYS, type StandIn } from "../stand-in/call.ts";
import { startDeepgramStandIn, type DeepgramStandInCall } from "../stand-in/deepgram.ts";
import { joinSound } from "../stand-in/page.ts";

const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FAKE_CLAUDE = join(SERVER_DIR, "testing", "fake-claude-cli.ts");
const FAKE_ACP = join(SERVER_DIR, "testing", "fake-acp-cli.ts");
const FAKE_CODEX = join(SERVER_DIR, "testing", "fake-codex-app-server.ts");
export const LONG_ANSWER = "The Falcon weighs nine hundred and eighty grams and costs one thousand four hundred dollars at two of the shops that I looked at today. The Heron weighs a little more than that and lasts for nineteen hours on one charge according to every review. The Wren is the cheapest one.";
export const SHORT_ANSWER = "The Falcon is the lightest and the Wren the cheapest.";
export const ALOUD_ANSWER = "The Falcon is the lighter one by far.";
export const BLOCKED_ANSWER = "I was not allowed to do that.";
export const BACKGROUND_ANSWER = "The comparison is back and the Falcon wins.";
type Card = { requestId?: string; answered?: string; answeredText?: string; answeredBy?: unknown };
type Line = { id: string; role: string; kind: string; text?: string; via?: string; callId?: string; steered?: boolean; replyToId?: string; card?: Card; call?: Record<string, unknown> };
export type Bot = { id: string; threadId: string; name: string };

let child: ChildProcess;
export let service: StandIn<DeepgramStandInCall>;
export let home = "", base = "", output = "", release = "", prompts = "", refuseSteer = "", toolCalls = "", blockedResults = "", trace = "";

export const request = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`${base}${path}`, {
    method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) as any };
};
export const post = (path: string, body: unknown, headers?: Record<string, string>) => request("POST", path, body, headers);
export const get = async (path: string) => (await request("GET", path)).body;
export const createBot = async (instanceId = "claude", model = "claude-fake"): Promise<Bot> => {
  const { bot } = (await post("/api/bots", {})).body as { bot: Bot };
  expect((await request("PATCH", `/api/bots/${bot.id}`, { modelSelection: { instanceId, model } })).status).toBe(200);
  return bot;
};
export const lines = async (threadId: string): Promise<Line[]> => (await get(`/api/threads/${threadId}/messages`)).messages;
export const words = async (threadId: string, callId: string): Promise<CallTurn[]> =>
  (await request("GET", `/api/voice/call/${callId}/words?threadId=${threadId}`, undefined, { origin: base, "sec-fetch-site": "same-origin" })).body.turns;
export const isBusy = async (botId: string): Promise<boolean> => (await get("/api/bots")).bots.find((bot: { id: string; busy?: boolean }) => bot.id === botId)?.busy === true;
export const stop = async (botId: string) => {
  await expect.poll(async () => {
    if (await isBusy(botId)) await post(`/api/bots/${botId}/interrupt`, {});
    return isBusy(botId);
  }, { timeout: 20_000, interval: 500 }).toBe(false);
};

export const startCall = async (bot: Bot, client: LiveClient = "desktop", headers?: Record<string, string>, from?: { origin: string; session: string }) => {
  const opening = service.nextCall();
  const started = await post("/api/voice/call/start", { botId: bot.id, threadId: bot.threadId, client }, headers);
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const line = await opening;
  const { call, sound } = started.body as Extract<CallStart, { call: LiveCallState }>;
  return { call, sound, line, page: await joinSound(base, call.callId, from), hangUp: () => post("/api/voice/call/end", { callId: call.callId }) };
};
export const current = async () => (await get("/api/voice/call")).call as LiveCallState | null;

export function onACallServer(): void {
  beforeAll(async () => {
    for (const fake of [FAKE_CLAUDE, FAKE_ACP, FAKE_CODEX]) chmodSync(fake, 0o755);
    service = await startDeepgramStandIn();
    home = mkdtempSync(join(tmpdir(), "tako-call-"));
    release = join(home, "work.done");
    prompts = join(home, "prompts");
    refuseSteer = join(home, "refuse-steer");
    toolCalls = join(home, "tool-calls.json");
    trace = join(home, "trace.log");
    mkdirSync(prompts);
    mkdirSync(join(home, ".tako"));
    const routes = join(home, "text-routes.json");
    writeFileSync(routes, JSON.stringify({ "in the language the requests are written in.": "Bảng cửu chương sáu", [LONG_ANSWER]: SHORT_ANSWER }));
    const blocks = join(home, "blocks.json");
    blockedResults = join(home, "blocked-results.jsonl");
    writeFileSync(blocks, JSON.stringify({ neverAskRules: JSON.stringify({ decision: "block", why: "Nobody asked for another bot.", rule: null }) }));
    const markers = join(home, "marker-replies.json");
    writeFileSync(markers, JSON.stringify({ "finished [thread id": BACKGROUND_ANSWER, "finished job ": BACKGROUND_ANSWER, "[Tako app: the voice call": "You asked me to look at a page, and I am on it.", "Weigh the laptops": `aloud: ${ALOUD_ANSWER}`, "WEIGH-THEM": "The Falcon is the lightest.", "compare the three laptops": "I have someone on it." }));
    const claude = { driver: "claudeAgent", config: { cli: FAKE_CLAUDE, permissionMode: "bypassPermissions" } };
    const hands = { FAKE_CLAUDE_MARKER_REPLIES: markers, FAKE_CLAUDE_TOOL_CALLS_FILE: toolCalls, FAKE_CLAUDE_RELEASE: release, FAKE_CLAUDE_REPLIES: JSON.stringify([BACKGROUND_ANSWER]) };
    writeFileSync(join(home, ".tako", "config.json"), JSON.stringify({
      tts: { deepgramKey: STAND_IN_KEYS.good },
      permissions: savedMode("full"),
      features: { llmThreadTitles: false },
      instances: {
        claude: { ...claude, environment: { FAKE_CLAUDE_REPLIES: JSON.stringify(["Six times seven is 42."]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_DUMP_DIR: prompts } },
        works: { ...claude, environment: {
          FAKE_CLAUDE_REPLIES: JSON.stringify([LONG_ANSWER]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: release,
          FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
        } },
        hands: { ...claude, environment: hands },
        handsAndAnswersSteers: { ...claude, environment: { ...hands, FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_LATE_STEER_GATE: "unused" } },
        hangs: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "hang" }, config: { cli: FAKE_ACP, fullAuto: true } },
        parked: { driver: "codex", environment: { FAKE_CODEX_MODE: "question", FAKE_CODEX_ASK_HOLD: "1", FAKE_CODEX_STEER_ERROR_FILE: refuseSteer }, config: { cli: FAKE_CODEX } },
        asks: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "permission" }, config: { cli: FAKE_ACP, fullAuto: false } },
        blocked: { ...claude, environment: {
          FAKE_CLAUDE_VERSION: "2.1.296", FAKE_CLAUDE_TEXT_ROUTES: blocks, FAKE_CLAUDE_TOOL_RESULTS: blockedResults, FAKE_CLAUDE_REPLIES: JSON.stringify([BLOCKED_ANSWER]),
          FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ server: "agents", name: "tako_action", input: { action: "bot.create", input: { name: "Helper" } } }]),
        } },
        questions: { driver: "grokAgent", environment: { FAKE_ACP_MODE: "question" }, config: { cli: FAKE_ACP, fullAuto: false } },
      },
    }));
    const port = await freePortBlock([0, 1]);
    base = `http://127.0.0.1:${port}`;
    child = spawn(process.execPath, [join(SERVER_DIR, "index.ts")], {
      cwd: join(SERVER_DIR, "..", ".."),
      env: {
        TAKO_DISABLE_MODEL_CATALOG_FETCH: "1",
        ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
        NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE,
        HOME: home, USERPROFILE: home,
        TAKO_PORT: String(port), TAKO_WEBHOOK_PORT: String(port + 1),
        ...service.env, TAKO_VOICE_TRACE: trace, TAKO_DEV_TRUST_LOCAL_BROWSER: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk) => (output += chunk));
    child.stderr!.on("data", (chunk) => (output += chunk));
    const deadline = Date.now() + 90_000;
    for (;;) {
      const up = await fetch(`${base}/api/health`).then((response) => response.ok, () => false);
      if (up) break;
      if (Date.now() > deadline || child.exitCode !== null) throw new Error(`the server never came up. output:\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }, 120_000);

  afterAll(async () => {
    if (child) await waitForExit(child, { signal: "SIGTERM" });
    await service?.stop();
    const traced = readFileSync(trace, "utf8");
    if (home) await removeTempDir(home);
    for (const text of [output, traced]) expect(text).not.toContain(STAND_IN_KEYS.good);
  });

  beforeEach(() => rmSync(release, { force: true }));
  afterEach(async () => {
    const left = await current();
    if (left) await post("/api/voice/call/end", { callId: left.callId });
    writeFileSync(release, "");
    for (const { id, busy } of (await get("/api/bots")).bots as Array<{ id: string; busy?: boolean }>) if (busy) await post(`/api/bots/${id}/interrupt`, {});
  });
}
