#!/usr/bin/env -S node --experimental-strip-types
import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { KOKORO_RATE, LocalVoiceEngine } from "../apps/server/local-voice/engine.ts";
import { ModelStore } from "../apps/server/local-voice/models.ts";
import { encodeWav } from "../apps/server/local-voice/wav.ts";
import { findChrome, launchPipeChrome } from "../apps/server/testing/chrome-pipe.ts";
import { removeTempDir, waitForExit } from "../apps/server/testing/cleanup.ts";
import { freePortBlock } from "../apps/server/testing/ports.ts";
import { AGENT_NAME } from "../apps/server/voice/elevenlabs-agents.ts";
import { STAND_IN_KEYS, VOICE_RATE, type Reaction, type ScriptedTurn, type StandIn } from "../apps/server/voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../apps/server/voice/stand-in/deepgram.ts";
import { startElevenLabsStandIn } from "../apps/server/voice/stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../apps/server/voice/stand-in/gemini.ts";
import type { ElevenLabsAgent, ElevenLabsAgentState } from "../packages/shared/voice-services.ts";
import { verificationServerArgs, verificationServerEnvironment } from "./control-tako.ts";
import { callTap, type CallMark, type TurnSound, type VoiceSound } from "./testing/voice-call-tap.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: opts } = parseArgs({ options: { service: { type: "string", default: "deepgram" }, real: { type: "boolean", default: false }, recording: { type: "string" }, "natural-voice": { type: "string" }, ui: { type: "string" }, chrome: { type: "string" } } });

const SERVICES: Record<string, { keySetting: string; startStandIn(script: readonly ScriptedTurn[]): Promise<StandIn> }> = {
  deepgram: { keySetting: "TAKO_DEEPGRAM_API_KEY", startStandIn: startDeepgramStandIn },
  gemini: { keySetting: "TAKO_GEMINI_API_KEY", startStandIn: startGeminiStandIn },
  elevenlabs: { keySetting: "TAKO_TTS_KEY", startStandIn: startElevenLabsStandIn },
};

const LINES: Array<{ at: number; words: string; reaction: Reaction }> = [
  { at: 3, words: "Hi, can you hear me?", reaction: { say: "Yes, I can hear you." } },
  { at: 9, words: "Find three laptops under one kilo and write me a short comparison.", reaction: { delegate: "Find three laptops under one kilo and compare them" } },
  { at: 19, words: "What's eighteen percent of two hundred and forty?", reaction: { say: "Forty-three point two.", seconds: 4.1 } },
  { at: 27, words: "Tell me a long story about the sea.", reaction: { say: "Once upon a time there was a sea.", seconds: 25 } },
];
const TALK_OVER = { words: "Okay, that's enough, thank you.", reaction: { say: "All right." } };
const COMPARISON = "The Falcon weighs nine hundred and eighty grams and costs one thousand four hundred dollars at two of the shops that I looked at today. The Heron weighs a little more than that and lasts for nineteen hours on one charge according to every review. The Wren is the cheapest one.";
const SHORT_COMPARISON = "The Falcon is the lightest and the Wren the cheapest.";
const ANSWER_WAIT_S = 15, TALK_OVER_AFTER_S = 2, PAUSE_BEFORE_RESULT_S = 5, RESULT_S = 10;
const MAX_SILENCE_MS = 200, MAX_HEARD_ERROR_MS = 100, METER_ERROR_MS = 20, TIME_TO_NOTICE_MS = 1_000;

const key = opts.real ? process.env.TAKO_VOICE_REAL_KEY : STAND_IN_KEYS.good;
delete process.env.TAKO_VOICE_REAL_KEY;
if (!key) throw new Error("--real needs a key in TAKO_VOICE_REAL_KEY");
const service = SERVICES[opts.service];
if (!service) throw new Error(`--service takes ${Object.keys(SERVICES).join(", ")}`);
if (!opts.real) process.env.TAKO_TEST_SERVER_ENTRY = join(ROOT, "scripts/testing/server-on-this-computer-only.ts");
const chromePath = opts.chrome ?? findChrome();
if (!chromePath) throw new Error("no Chrome found: pass --chrome PATH");

const printed: string[] = [];
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write;
  stream.write = function (this: typeof stream, ...args: unknown[]) {
    printed.push(String(args[0]));
    return Reflect.apply(write, this, args);
  } as typeof write;
}

function pcmOf(wav: Buffer): { rate: number; samples: Buffer } {
  const data = wav.indexOf("data");
  return { rate: wav.readUInt32LE(24), samples: wav.subarray(data + 8) };
}

type PersonVoice = (words: string) => Promise<Buffer>;

const robotVoice: PersonVoice = async (words) => execFileSync("espeak-ng", ["-v", "en-us", "-s", "150", "--stdout", words], { maxBuffer: 1 << 26 });

async function naturalVoice(modelsDir: string): Promise<PersonVoice> {
  const models = new ModelStore({ dir: modelsDir });
  await models.ensure();
  const engine = new LocalVoiceEngine(models);
  return async (words) => Buffer.from(encodeWav(await engine.speak(words, "am_michael", 1), KOKORO_RATE));
}

async function spokenWav(voice: PersonVoice, lines: ReadonlyArray<{ at: number; words: string }>): Promise<Buffer> {
  const spoken: Array<{ at: number; rate: number; samples: Buffer }> = [];
  for (const { at, words } of lines) spoken.push({ at, ...pcmOf(await voice(words)) });
  const { rate } = spoken[0]!, last = spoken.at(-1)!;
  const wav = Buffer.alloc(44 + last.at * rate * 2 + last.samples.length);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (const { at, samples } of spoken) samples.copy(wav, 44 + at * rate * 2);
  return wav;
}

function secondsOf(wav: Buffer): number {
  return pcmOf(wav).samples.length / wav.readUInt32LE(28);
}

async function buildPage(outDir: string): Promise<string> {
  const { build } = await import("vite");
  await build({ configFile: join(ROOT, "vite.config.ts"), logLevel: "error", mode: "production", build: { outDir, emptyOutDir: true, reportCompressedSize: false, chunkSizeWarningLimit: 100_000 } });
  return outDir;
}

const work = mkdtempSync(join(tmpdir(), "tako-voice-call-"));
const cleanups: Array<() => Promise<unknown>> = [];
const recording = opts.recording ?? join(work, "person.wav");
const release = join(work, "job.done"), trace = join(work, "service.log"), serverLog = join(work, "server.log"), dataDir = join(work, "data");

async function startServer(staticDir: string, addresses: NodeJS.ProcessEnv): Promise<string> {
  const routes = join(work, "text-routes.json");
  writeFileSync(routes, JSON.stringify({ [COMPARISON]: SHORT_COMPARISON }));
  mkdirSync(join(dataDir, "tmp"), { recursive: true });
  writeFileSync(join(dataDir, "config.json"), JSON.stringify({
    features: { smartSetupChoices: false, llmThreadTitles: false }, language: "en",
    instances: { claude: {
      driver: "claudeAgent", config: { cli: join(ROOT, "apps/server/testing/fake-claude-cli.ts"), permissionMode: "bypassPermissions" },
      environment: {
        FAKE_CLAUDE_REPLIES: JSON.stringify([COMPARISON]), FAKE_CLAUDE_TEXT_ROUTES: routes, FAKE_CLAUDE_RELEASE: release,
        FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([{ name: "Bash", input: { command: "compare" }, hold: true }]),
      },
    } },
  }));
  const port = await freePortBlock([0, 1]), url = `http://127.0.0.1:${port}`;
  const env = {
    ...verificationServerEnvironment(process.env, dataDir, port), ...addresses,
    TAKO_STATIC_DIR: staticDir, TAKO_NO_TEST_BOTS: "1", TAKO_VOICE_TRACE: trace, [service!.keySetting]: key,
  };
  const log = openSync(serverLog, "a", 0o600);
  const child = spawn(process.execPath, verificationServerArgs(env), { cwd: ROOT, env, stdio: ["ignore", log, log] });
  closeSync(log);
  cleanups.unshift(() => waitForExit(child, { signal: "SIGTERM" }));
  for (const deadline = Date.now() + 60_000; ; await sleep(100)) {
    if (await fetch(`${url}/api/health`).then(({ ok }) => ok, () => false)) return url;
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the server did not start:\n${readFileSync(serverLog, "utf8").slice(-2_000)}`);
  }
}

async function askServer<Answer>(url: string, method: string, path: string, body?: object): Promise<Answer> {
  const response = await fetch(`${url}/api/voice/elevenlabs/${path}`, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(`the server answered ${response.status} to ${method} ${path}`);
  return await response.json() as Answer;
}

async function takoAgentsListed(url: string): Promise<string[]> {
  const { agents, trouble } = await askServer<{ agents?: ElevenLabsAgent[]; trouble?: string }>(url, "GET", "agents");
  if (!agents) throw new Error(`ElevenLabs did not list the account's agents: ${trouble}`);
  return agents.filter(({ name }) => name === AGENT_NAME).map(({ id }) => id);
}

async function turnElevenLabsCallsOn(url: string): Promise<void> {
  if ((await takoAgentsListed(url)).length) throw new Error("this ElevenLabs account already has an agent named Tako, so nothing was made and no call was held");
  let made: string | undefined;
  cleanups.unshift(async () => {
    const removed = await askServer<ElevenLabsAgentState>(url, "DELETE", "tako-agent").then(({ refused }) => refused?.reason, String);
    let listed = [""];
    for (let look = 0; listed.length && look < 5; look += 1) {
      if (look) await sleep(2_000);
      listed = await takoAgentsListed(url).catch((error: unknown) => [String(error)]);
    }
    if (removed || listed.length) throw new Error(`NOT EVERYTHING WAS REMOVED FROM THE ELEVENLABS ACCOUNT (${removed ?? "still listed"}). Remove by hand the agent ${[made, ...listed].filter(Boolean).join(", ")} and its tools delegate and end_call`);
    if (made) console.log(`${new Date().toISOString()} agent removed ${made}`);
  });
  const { agent, refused } = await askServer<ElevenLabsAgentState>(url, "PUT", "agent", { whose: "tako" });
  if (!agent) throw new Error(`ElevenLabs made no agent: ${refused?.reason}`);
  made = agent.id;
  console.log(`${new Date().toISOString()} agent made ${made}`);
}

function timesKeyWasWritten(): number {
  const files = readdirSync(work, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return [printed.join(""), ...files.map(({ parentPath, name }) => readFileSync(join(parentPath, name), "latin1"))].reduce((times, text) => times + text.split(key!).length - 1, 0);
}

const PRESET = { "tako-analytics-opt-out": "1", "tako-email-gate": "skipped", "tako-simple-mode-prompt": "1", "grok-move-2026-11": "1", "tako-advanced-mode": "0" };

interface ChatMessage { kind: string; role: string; at: number; via?: string; call?: unknown }

async function holdCall(url: string, talkOver: Buffer): Promise<{ marks: CallMark[]; sound: VoiceSound; talkOverAt: number | null; answerDueAt: number; chat: ChatMessage[] }> {
  const chrome = await launchPipeChrome(chromePath!, [
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${recording}%noloop`,
    "--autoplay-policy=no-user-gesture-required", "--window-size=1280,800",
  ]);
  cleanups.unshift(() => chrome.close());
  const page = await chrome.page();
  await page.beforeLoad(`for (const [name, value] of Object.entries(${JSON.stringify(PRESET)})) localStorage.setItem(name, value); ${callTap}`);
  await page.navigate(url);
  const shows = async (look: string, seconds: number): Promise<boolean> => {
    for (const deadline = Date.now() + seconds * 1000; Date.now() < deadline; await sleep(100)) if (await page.evaluate<boolean>(`Boolean(${look})`).catch(() => false)) return true;
    return false;
  };
  const until = async (what: string, look: string, seconds: number) => {
    if (!await shows(look, seconds)) throw new Error(`the page never showed ${what}; it shows: ${(await page.evaluate<string>("document.body.innerText")).slice(0, 500)}`);
  };
  const button = (name: string) => `[...document.querySelectorAll("button")].find((button) => button.getAttribute("aria-label")?.startsWith(${JSON.stringify(name)}))`;
  await until("a call button", button("Call "), 30);
  await page.evaluate(`${button("Call ")}.click()`);
  await until("an open microphone", `callMarks.some(({ what }) => what === "microphone-open")`, 20);
  await sleep(secondsOf(readFileSync(recording)) * 1000);
  let talkOverAt: number | null = null;
  if (await shows(`callMarks.some(({ what, at }) => what === "voice" && at > callMarks.findLast(({ what, loud }) => what === "person" && loud).at)`, ANSWER_WAIT_S)) {
    await sleep(TALK_OVER_AFTER_S * 1000);
    talkOverAt = Date.now();
    await page.evaluate(`sayIntoMicrophone(${JSON.stringify(talkOver.toString("base64"))})`);
    await sleep(secondsOf(talkOver) * 1000);
  }
  await sleep(PAUSE_BEFORE_RESULT_S * 1000);
  const answerDueAt = Date.now();
  writeFileSync(release, "");
  await sleep(RESULT_S * 1000);
  const trouble = await page.evaluate<string | null>(`document.querySelector("[data-call-trouble]")?.dataset.callTrouble ?? null`);
  if (trouble) console.log(`the page shows trouble: ${trouble}`);
  else await page.evaluate(`${button("Hang up")}.click()`);
  await sleep(1_500);
  const { bots: [bot] } = await (await fetch(`${url}/api/bots?messages=0`)).json() as { bots: Array<{ threadId: string }> };
  const { messages } = await (await fetch(`${url}/api/threads/${bot!.threadId}/messages`)).json() as { messages: ChatMessage[] };
  return { marks: await page.evaluate<CallMark[]>("callMarks"), sound: await page.evaluate<VoiceSound>("voiceSound"), talkOverAt, answerDueAt, chat: messages };
}

function describe(mark: CallMark): string {
  switch (mark.what) {
    case "microphone-open": return "microphone open";
    case "person": return `microphone ${mark.loud ? "loud" : "quiet"}`;
    case "voice": return `voice audible for ${Math.round(mark.until - mark.at)} ms`;
    case "heard": return `told the server ${mark.ms} ms of ${mark.turn} were heard`;
    case "frame": return `server: ${[mark.type, mark.turn, mark.who, mark.final && "final", mark.who === "person" && JSON.stringify(mark.text), mark.speaking !== undefined && (mark.speaking ? "started" : "stopped"), mark.trouble].filter(Boolean).join(" ")}`;
  }
}

function fromFirstToLastSound({ audibleSamples }: TurnSound, playedMs: number): number {
  const end = playedMs / 1000 * VOICE_RATE, played = audibleSamples.filter(({ from }) => from < end), last = played.at(-1);
  return last ? Math.round((Math.min(last.until, end) - played[0]!.from) / VOICE_RATE * 1000) : 0;
}

function heardTurns(marks: CallMark[], sound: VoiceSound) {
  return marks.flatMap((heard) => {
    if (heard.what !== "heard") return [];
    const frame = (type: string) => marks.find((mark) => mark.what === "frame" && mark.type === type && mark.turn === heard.turn);
    const began = frame("voice")!, stop = frame("stop");
    const audible = marks.filter((mark) => mark.what === "voice").filter((mark) => mark.at >= began.at && mark.at < heard.at);
    if (!audible.length) return [];
    const { until } = audible.at(-1)!;
    const person = stop && marks.findLast((mark) => mark.what === "person" && mark.loud && mark.at <= stop.at);
    const measured = Math.round(until - audible[0]!.at), turn = sound[heard.turn]!, span = (playedMs: number) => fromFirstToLastSound(turn, playedMs);
    return [{
      told: heard.ms, audibleInTold: span(heard.ms), measured,
      right: heard.ms <= Math.ceil(turn.samples / VOICE_RATE * 1000) && measured >= span(heard.ms - MAX_HEARD_ERROR_MS) - METER_ERROR_MS && measured <= span(heard.ms + MAX_HEARD_ERROR_MS) + METER_ERROR_MS,
      stoppedAfterItsEnd: Boolean(stop && stop.at > heard.at),
      ...(stop && person ? { cut: { afterPerson: Math.round(until - person.at), afterStop: Math.round(until - stop.at) } } : {}),
    }];
  });
}

function answeredWhileWorking(marks: CallMark[], workFrom: number, workUntil: number): boolean {
  const spoke = marks.find((mark) => mark.what === "person" && mark.loud && mark.at > workFrom);
  return Boolean(spoke && marks.some((mark) => mark.what === "voice" && mark.at > spoke.at && mark.at < workUntil));
}

type Outcome = "ok" | "FAIL" | "not tried";

function talkedOver(marks: CallMark[], talkOverAt: number | null): [string, Outcome] {
  const what = "the voice was talked over";
  if (talkOverAt === null) return [`${what}: no voice answered the last line`, "FAIL"];
  const person = marks.find((mark) => mark.what === "person" && mark.loud && mark.at >= talkOverAt);
  if (!person) return [`${what}: the microphone carried no line`, "FAIL"];
  const voice = marks.findLast((mark) => mark.what === "frame" && mark.type === "voice" && mark.at < person.at) as Extract<CallMark, { what: "frame" }>;
  const stop = marks.find((mark) => mark.what === "frame" && mark.type === "stop" && mark.turn === voice.turn);
  if (stop) return [what, stop.at >= person.at ? "ok" : "FAIL"];
  const ended = marks.find((mark) => mark.what === "heard" && mark.turn === voice.turn);
  if (ended && ended.at < person.at + TIME_TO_NOTICE_MS) return [`${what}: it ended by itself ${ended.at < person.at ? "before the person began" : `${Math.round(ended.at - person.at)} ms after the person began`}`, "not tried"];
  return [what, "FAIL"];
}

let failed = false;
try {
  const voice = opts["natural-voice"] ? await naturalVoice(opts["natural-voice"]) : robotVoice;
  if (!opts.recording) writeFileSync(recording, await spokenWav(voice, LINES));
  const talkOver = await spokenWav(voice, [{ at: 0, words: TALK_OVER.words }]);
  const page = opts.ui ?? await buildPage(join(work, "ui"));
  const standIn = opts.real ? null : await service.startStandIn([...LINES, TALK_OVER]);
  if (standIn) cleanups.unshift(() => standIn.stop());
  const url = await startServer(page, standIn?.env ?? {});
  if (opts.service === "elevenlabs") await turnElevenLabsCallsOn(url);
  const { marks, sound, talkOverAt, answerDueAt, chat } = await holdCall(url, talkOver);
  marks.sort((a, b) => a.at - b.at);
  const opened = marks.find(({ what }) => what === "microphone-open")!.at;
  console.log("\nThe page, from the microphone opening");
  for (const mark of marks) console.log(`+${Math.round(mark.at - opened)} ms ${describe(mark)}`);

  const heard = heardTurns(marks, sound);
  const outcome = (ok: boolean): Outcome => ok ? "ok" : "FAIL";
  const checks: Array<[string, Outcome]> = [
    ["the request is in the chat", outcome(chat.some(({ via }) => via === "call"))],
    ["the bot's answer is in the chat", outcome(chat.some(({ role, kind }) => role === "bot" && kind === "text"))],
    ["the call left its line in the chat", outcome(chat.some(({ call }) => call))],
    ["the voice answered the person while the bot worked", outcome(answeredWhileWorking(marks, chat.find(({ via }) => via === "call")?.at ?? Infinity, answerDueAt))],
    talkedOver(marks, talkOverAt),
    ["no voice was stopped after its end", outcome(!heard.some(({ stoppedAfterItsEnd }) => stoppedAfterItsEnd))],
    ...heard.flatMap(({ cut, told, audibleInTold, measured, right }): Array<[string, Outcome]> => [
      ...(cut ? [[`silent ${cut.afterPerson} ms after the person began, ${cut.afterStop} ms after the server said stop`, outcome(cut.afterStop <= MAX_SILENCE_MS)] as [string, Outcome]] : []),
      [`${told} ms told as heard, ${audibleInTold} ms of them from the first to the last sound, ${measured} ms audible`, outcome(right)],
    ]),
  ];
  console.log("\nChecks");
  for (const [what, result] of checks) console.log(`${result.padEnd(4)} ${what}`);
  console.log(`Every check applies to ${opts.service}: each is taken at the page, after the service's own messages.`);
  failed = checks.some(([, result]) => result === "FAIL");
} catch (error) {
  console.error(String(error));
  failed = true;
}
if (existsSync(trace)) console.log(`\nThe service's messages\n${readFileSync(trace, "utf8")}`);
for (const cleanup of cleanups) {
  await cleanup().catch((error: unknown) => {
    console.error(String(error));
    failed = true;
  });
}
const connected = existsSync(serverLog) && /\[call\] ended .* seconds=(\d+)/.exec(readFileSync(serverLog, "utf8"))?.[1];
console.log(connected ? `The call was connected for ${connected} s` : "The server recorded no call");
const keyWritten = timesKeyWasWritten();
console.log(`The key's text is in the printout and the files of this run ${keyWritten} times`);
await removeTempDir(work);
if (keyWritten) failed = true;
process.exit(failed ? 1 : 0);
