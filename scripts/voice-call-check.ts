#!/usr/bin/env -S node --experimental-strip-types
// Holds one call in Google Chrome, with a recording for a microphone, against a disposable server whose bot is a stand-in.
//   node --experimental-strip-types scripts/voice-call-check.ts [--real] [--recording FILE.wav] [--ui DIR] [--chrome PATH]
// Without --real the voice service is a stand-in too, and the run fails when the voice takes too long to fall silent or
// the page miscounts how much of it was heard. With --real it is Deepgram, with the key from TAKO_DEEPGRAM_API_KEY; that
// call is billed to the key. Prints the order and times of what happened: no words and no key.
// Without --recording, espeak-ng speaks LINES. --ui is a page built with VITE_TAKO_LIVE_CALL=1.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { findChrome, launchPipeChrome } from "../apps/server/testing/chrome-pipe.ts";
import { removeTempDir, waitForExit } from "../apps/server/testing/cleanup.ts";
import { freePortBlock } from "../apps/server/testing/ports.ts";
import { STAND_IN_KEYS, startDeepgramStandIn, type Reaction } from "../apps/server/voice/stand-in/deepgram.ts";
import { verificationServerArgs, verificationServerEnvironment } from "./control-tako.ts";
import { callTap, type CallMark } from "./testing/voice-call-tap.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: opts } = parseArgs({ options: { real: { type: "boolean", default: false }, recording: { type: "string" }, ui: { type: "string" }, chrome: { type: "string" } } });

const LINES: Array<{ at: number; words: string; reaction: Reaction }> = [
  { at: 3, words: "Hi, can you hear me?", reaction: { say: "Yes, I can hear you." } },
  { at: 9, words: "Find three laptops under one kilo and write me a short comparison.", reaction: { delegate: "Find three laptops under one kilo and compare them" } },
  { at: 19, words: "What's eighteen percent of two hundred and forty?", reaction: { say: "Forty-three point two." } },
  { at: 27, words: "Tell me a long story about the sea.", reaction: { say: "Once upon a time there was a sea.", seconds: 25 } },
  { at: 37, words: "Okay, that's enough, thank you.", reaction: { say: "All right." } },
];
const COMPARISON = "The Falcon weighs nine hundred and eighty grams and costs one thousand four hundred dollars at two of the shops that I looked at today. The Heron weighs a little more than that and lasts for nineteen hours on one charge according to every review. The Wren is the cheapest one.";
const SHORT_COMPARISON = "The Falcon is the lightest and the Wren the cheapest.";
const PAUSE_BEFORE_RESULT_S = 5, RESULT_S = 10;
const MAX_SILENCE_MS = 200, MAX_HEARD_ERROR_MS = 100;

const key = opts.real ? process.env.TAKO_DEEPGRAM_API_KEY : STAND_IN_KEYS.good;
delete process.env.TAKO_DEEPGRAM_API_KEY;
if (!key) throw new Error("--real needs a key in TAKO_DEEPGRAM_API_KEY");
const chromePath = opts.chrome ?? findChrome();
if (!chromePath) throw new Error("no Chrome found: pass --chrome PATH");

function pcmOf(wav: Buffer): { rate: number; samples: Buffer } {
  const data = wav.indexOf("data");
  return { rate: wav.readUInt32LE(24), samples: wav.subarray(data + 8) };
}

function speakLines(file: string): void {
  const spoken = LINES.map(({ at, words }) => ({ at, ...pcmOf(execFileSync("espeak-ng", ["-v", "en-us", "-s", "150", "--stdout", words], { maxBuffer: 1 << 26 })) }));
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
  writeFileSync(file, wav);
}

function secondsOf(file: string): number {
  const wav = readFileSync(file);
  return pcmOf(wav).samples.length / wav.readUInt32LE(28);
}

async function buildPage(outDir: string): Promise<string> {
  process.env.VITE_TAKO_LIVE_CALL = "1";
  const { build } = await import("vite");
  await build({ configFile: join(ROOT, "vite.config.ts"), logLevel: "error", mode: "production", build: { outDir, emptyOutDir: true, reportCompressedSize: false, chunkSizeWarningLimit: 100_000 } });
  return outDir;
}

const work = mkdtempSync(join(tmpdir(), "tako-voice-call-"));
const cleanups: Array<() => Promise<unknown>> = [() => removeTempDir(work)];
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
    TAKO_STATIC_DIR: staticDir, TAKO_NO_TEST_BOTS: "1", TAKO_VOICE_TRACE: trace, TAKO_DEEPGRAM_API_KEY: key,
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

const PRESET = { "tako-analytics-opt-out": "1", "tako-email-gate": "skipped", "tako-simple-mode-prompt": "1", "grok-move-2026-11": "1", "tako-advanced-mode": "0" };

async function holdCall(url: string): Promise<{ marks: CallMark[]; chat: Array<{ kind: string; via?: string; role: string; call?: unknown }> }> {
  const chrome = await launchPipeChrome(chromePath!, [
    "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${recording}%noloop`,
    "--autoplay-policy=no-user-gesture-required", "--window-size=1280,800",
  ]);
  cleanups.unshift(() => chrome.close());
  const page = await chrome.page();
  await page.beforeLoad(`for (const [name, value] of Object.entries(${JSON.stringify(PRESET)})) localStorage.setItem(name, value); ${callTap}`);
  await page.navigate(url);
  const until = async (what: string, look: string, seconds: number) => {
    for (const deadline = Date.now() + seconds * 1000; Date.now() < deadline; await sleep(100)) if (await page.evaluate<boolean>(`Boolean(${look})`).catch(() => false)) return;
    throw new Error(`the page never showed ${what}; it shows: ${(await page.evaluate<string>("document.body.innerText")).slice(0, 500)}`);
  };
  const button = (name: string) => `[...document.querySelectorAll("button")].find((button) => button.getAttribute("aria-label")?.startsWith(${JSON.stringify(name)}))`;
  await until("a call button", button("Call "), 30);
  await page.evaluate(`${button("Call ")}.click()`);
  await until("an open microphone", `callMarks.some(({ what }) => what === "microphone-open")`, 20);
  await sleep((secondsOf(recording) + PAUSE_BEFORE_RESULT_S) * 1000);
  writeFileSync(release, "");
  await sleep(RESULT_S * 1000);
  const trouble = await page.evaluate<string | null>(`document.querySelector("[data-call-trouble]")?.dataset.callTrouble ?? null`);
  if (trouble) console.log(`the page shows trouble: ${trouble}`);
  else await page.evaluate(`${button("Hang up")}.click()`);
  await sleep(1_500);
  const { bots: [bot] } = await (await fetch(`${url}/api/bots?messages=0`)).json() as { bots: Array<{ threadId: string }> };
  const { messages } = await (await fetch(`${url}/api/threads/${bot!.threadId}/messages`)).json() as { messages: Array<{ kind: string; via?: string; role: string }> };
  return { marks: await page.evaluate<CallMark[]>("callMarks"), chat: messages };
}

function describe(mark: CallMark): string {
  switch (mark.what) {
    case "microphone-open": return "microphone open";
    case "person": return `microphone ${mark.loud ? "loud" : "quiet"}`;
    case "voice": return `voice audible for ${Math.round(mark.until - mark.at)} ms`;
    case "heard": return `told the server ${mark.ms} ms of ${mark.turn} were heard`;
    case "frame": return `server: ${[mark.type, mark.turn, mark.who, mark.final && "final", mark.speaking !== undefined && (mark.speaking ? "started" : "stopped"), mark.trouble].filter(Boolean).join(" ")}`;
  }
}

/** For each time the voice was cut: how long it stayed audible, and what the page said was heard against what was. */
function cuts(marks: CallMark[]) {
  return marks.flatMap((heard) => {
    if (heard.what !== "heard") return [];
    const stop = marks.findLast((mark) => mark.what === "frame" && mark.type === "stop" && mark.at <= heard.at)!;
    const voice = marks.find((mark) => mark.what === "voice" && mark.at < heard.at && mark.until > stop.at - 1_000);
    const person = marks.findLast((mark) => mark.what === "person" && mark.loud && mark.at <= stop.at);
    if (voice?.what !== "voice" || !person) return [];
    return [{ afterPerson: Math.round(voice.until - person.at), afterStop: Math.round(voice.until - stop.at), told: heard.ms, audible: Math.round(voice.until - voice.at) }];
  });
}

let failed = false;
try {
  if (!opts.recording) speakLines(recording);
  const page = opts.ui ?? await buildPage(join(work, "ui"));
  const standIn = opts.real ? null : await startDeepgramStandIn(LINES);
  if (standIn) cleanups.unshift(() => standIn.stop());
  const url = await startServer(page, standIn ? { TAKO_DEEPGRAM_AGENT_URL: standIn.agentUrl, TAKO_DEEPGRAM_API: standIn.apiUrl } : {});
  const { marks, chat } = await holdCall(url);
  marks.sort((a, b) => a.at - b.at);
  const opened = marks.find(({ what }) => what === "microphone-open")!.at;
  console.log("\nThe service's messages");
  console.log(readFileSync(trace, "utf8"));
  console.log("The page, from the microphone opening");
  for (const mark of marks) console.log(`+${Math.round(mark.at - opened)} ms ${describe(mark)}`);

  const cutOff = cuts(marks);
  const checks: Array<[string, boolean]> = [
    ["the request is in the chat", chat.some(({ via }) => via === "call")],
    ["the bot's answer is in the chat", chat.some(({ role, kind }) => role === "bot" && kind === "text")],
    ["the call left its line in the chat", chat.some(({ call }) => call)],
    ["the voice was talked over", cutOff.length > 0],
    ...cutOff.flatMap(({ afterPerson, afterStop, told, audible }): Array<[string, boolean]> => [
      [`silent ${afterPerson} ms after the person began, ${afterStop} ms after the server said stop`, afterStop <= MAX_SILENCE_MS],
      [`${told} ms told as heard, ${audible} ms audible`, Math.abs(told - audible) <= MAX_HEARD_ERROR_MS],
    ]),
  ];
  console.log("\nChecks");
  for (const [what, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  failed = checks.some(([, ok]) => !ok);
} finally {
  for (const cleanup of cleanups) await cleanup().catch((error: unknown) => console.error(String(error)));
}
process.exit(failed ? 1 : 0);
