#!/usr/bin/env -S node --experimental-strip-types
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { findChrome, launchPipeChrome, type PipeChrome } from "../apps/server/testing/chrome-pipe.ts";
import { removeTempDir, waitForExit } from "../apps/server/testing/cleanup.ts";
import { freePortBlock } from "../apps/server/testing/ports.ts";
import { STAND_IN_KEYS } from "../apps/server/voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../apps/server/voice/stand-in/deepgram.ts";
import { verificationServerArgs, verificationServerEnvironment } from "./control-tako.ts";
import { directServiceStandIn } from "./testing/direct-service-stand-in.ts";
import { callTap, type CallMark } from "./testing/voice-call-tap.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: { models: { type: "string" }, ui: { type: "string" }, chrome: { type: "string" } } });
const chromePath = opts.chrome ?? findChrome();
if (!chromePath) throw new Error("no Chrome found: pass --chrome PATH");

const QUESTION = "What is the weather like in London today?";
const ANSWER = "It is mild and dry in London today. Take a light coat.";
const PRESET = { "tako-analytics-opt-out": "1", "tako-email-gate": "skipped", "tako-simple-mode-prompt": "1", "grok-move-2026-11": "1", "tako-advanced-mode": "0" };

const work = mkdtempSync(join(tmpdir(), "tako-voice-sound-"));
const HEADSET = "module-null-source source_name=headset";

function recording(name: string, { questionAtSecond, chatterFromSecond }: { questionAtSecond: number; chatterFromSecond?: number }): string {
  const say = (words: string) => {
    const wav = execFileSync("espeak-ng", ["-v", "en-us", "-s", "150", "--stdout", words], { maxBuffer: 1 << 26 });
    return { rate: wav.readUInt32LE(24), samples: wav.subarray(wav.indexOf("data") + 8) };
  };
  const line = say(QUESTION), talk = say("one two three four five six seven eight nine ten ".repeat(12));
  const end = chatterFromSecond ? chatterFromSecond * line.rate * 2 + talk.samples.length : (questionAtSecond + 60) * line.rate * 2;
  const wav = Buffer.alloc(44 + end);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(line.rate, 24);
  wav.writeUInt32LE(line.rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(end, 40);
  line.samples.copy(wav, 44 + questionAtSecond * line.rate * 2);
  if (chatterFromSecond) talk.samples.copy(wav, 44 + chatterFromSecond * line.rate * 2);
  const file = join(work, `${name}.wav`);
  writeFileSync(file, wav);
  return file;
}

async function buildPage(): Promise<string> {
  process.env.VITE_TAKO_LIVE_CALL = "1";
  const { build } = await import("vite");
  const outDir = join(work, "ui");
  await build({ configFile: join(ROOT, "vite.config.ts"), logLevel: "error", mode: "production", build: { outDir, emptyOutDir: true, reportCompressedSize: false, chunkSizeWarningLimit: 100_000 } });
  return outDir;
}

const WATCH = `
  window.shown = [];
  new MutationObserver(() => {
    const bar = document.querySelector("[data-call-phase]");
    const now = document.querySelector("[data-call-trouble]")?.dataset.callTrouble ?? bar?.dataset.callPhase ?? "none";
    const words = bar?.querySelector("bdi")?.textContent ?? "";
    const last = shown.at(-1);
    if (last?.phase !== now || last?.words !== words) shown.push({ phase: now, words, at: performance.timeOrigin + performance.now() });
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  window.sent = { frames: 0, loud: 0 };
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    if (data instanceof ArrayBuffer && this.url.endsWith("/sound")) {
      sent.frames += 1;
      if (new Int16Array(data).some((sample) => sample !== 0)) sent.loud += 1;
    }
    return send.call(this, data);
  };`;

interface Call {
  chrome: PipeChrome;
  url: string;
  evaluate<T>(expression: string): Promise<T>;
  until(what: string, look: string, seconds: number): Promise<void>;
  press(name: string): Promise<void>;
  phases(): Promise<string[]>;
}

interface Situation {
  chromeArgs: string[];
  beforeLoad?: string;
  onThisComputer?: "downloaded" | "not downloaded";
  prepare?(chrome: PipeChrome, url: string): Promise<unknown>;
  run(call: Call): Promise<Array<[string, boolean]>>;
  after?(): Promise<void>;
}

const BLOCK = (chrome: PipeChrome, origin: string) => chrome.send("Browser.setPermission", { permission: { name: "microphone" }, setting: "denied", origin });
const fakeMic = (file: string) => ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${file}%noloop`];
const inOrder = (phases: string[], wanted: string[]) => {
  let at = 0;
  for (const phase of phases) if (phase === wanted[at]) at += 1;
  return at === wanted.length;
};
const trouble = (name: string) => `document.querySelector("[data-call-trouble]")?.dataset.callTrouble === ${JSON.stringify(name)}`;
const phase = (name: string) => `document.querySelector("[data-call-phase]")?.dataset.callPhase === ${JSON.stringify(name)}`;

const SITUATIONS: Record<string, Situation> = {
  "relayed sound, muted, then the microphone's permission taken away": {
    chromeArgs: fakeMic(recording("relay", { questionAtSecond: 2, chatterFromSecond: 5 })),
    run: async ({ chrome, url, evaluate, until, press }) => {
      await until("the person's sound going out", "sent.loud > 20", 20);
      await press("Mute");
      await sleep(500);
      const before = await evaluate<{ frames: number; loud: number }>("({ ...sent })");
      await sleep(2_000);
      const after = await evaluate<{ frames: number; loud: number }>("({ ...sent })");
      await press("Unmute");
      await sleep(1_500);
      const unmuted = await evaluate<{ frames: number; loud: number }>("({ ...sent })");
      await BLOCK(chrome, url);
      await until("a refused microphone", trouble("mic-refused"), 5);
      return [
        [`muted for 2 s: ${after.frames - before.frames} frames sent, ${after.loud - before.loud} with sound in them`, after.frames - before.frames > 40 && after.loud === before.loud],
        [`unmuted: ${unmuted.loud - after.loud} frames with sound`, unmuted.loud > after.loud],
        ["permission taken away during the call: mic-refused", true],
      ];
    },
  },
  "a refused microphone": {
    chromeArgs: ["--use-fake-device-for-media-stream"],
    prepare: BLOCK,
    run: async ({ until }) => {
      await until("a refused microphone", trouble("mic-refused"), 15);
      return [["mic-refused", true]];
    },
  },
  "a microphone unplugged during the call, then plugged in again": {
    chromeArgs: ["--use-fake-ui-for-media-stream"],
    prepare: async () => {
      execFileSync("pulseaudio", ["-n", "--daemonize", "--exit-idle-time=-1", "--load=module-native-protocol-unix", `--load=${HEADSET}`], { stdio: "ignore" });
    },
    run: async ({ until, press, phases }) => {
      await until("the call", phase("quiet"), 20);
      await sleep(1_500);
      execFileSync("pactl", ["unload-module", "module-null-source"]);
      await until("a missing microphone", trouble("mic-missing"), 10);
      await press("Try again");
      await until("a microphone still missing", 'shown.filter(({ phase }) => phase === "mic-missing").length > 1', 10);
      execFileSync("pactl", ["load-module", ...HEADSET.split(" ")]);
      await press("Try again");
      await until("the call going on", phase("quiet"), 10);
      return [[`phases: ${(await phases()).join(" ")}`, true]];
    },
    after: async () => { execFileSync("pulseaudio", ["--kill"]); },
  },
  "direct sound": {
    chromeArgs: fakeMic(recording("direct", { questionAtSecond: 2, chatterFromSecond: 12 })),
    beforeLoad: directServiceStandIn,
    run: async ({ evaluate, until, press, phases }) => {
      await until("the person talking", phase("person"), 20);
      await until("the end of the question", phase("quiet"), 10);
      await evaluate(`directService.say("person", "What is the weather "); directService.say("person", "like?")`);
      await evaluate(`directService.speak(true); directService.say("bot", "Mild "); directService.say("bot", "and dry.")`);
      await until("the voice talking", phase("bot"), 5);
      await sleep(1_500);
      const level = await evaluate<boolean>(`document.querySelector("[data-call-phase]")?.dataset.callPhase === "bot"`);
      await evaluate("directService.speak(false)");
      await until("quiet again", phase("quiet"), 5);
      await until("the person talking on", phase("person"), 15);
      const heard = () => evaluate<{ packets: number; loudnessSum: number }>("directService.heard()");
      await press("Mute");
      await sleep(1_000);
      const before = await heard();
      await sleep(2_000);
      const muted = await heard();
      await press("Unmute");
      await sleep(2_000);
      const unmuted = await heard();
      const shown = await evaluate<Array<{ words: string }>>("shown");
      const pagesOnCall = () => evaluate<number>("directService.pagesOnCall()");
      const during = await pagesOnCall();
      await press("Hang up");
      await sleep(1_000);
      const after = await pagesOnCall();
      const { asked, told } = await evaluate<{ asked: Array<{ path: string; offer: boolean }>; told: string[] }>("({ asked: directService.asked, told: directService.told })");
      const all = await phases();
      return [
        [`phases: ${all.join(" ")}`, inOrder(all, ["connecting", "quiet", "person", "quiet", "bot", "quiet", "person"])],
        ["the phase follows the voice's own sound", level],
        ["the words of both", ["What is the weather like?", "Mild and dry."].every((words) => shown.some((moment) => moment.words === words))],
        [`muted for 2 s: ${muted.packets - before.packets} packets arrived, loudness ${(muted.loudnessSum - before.loudnessSum).toFixed(4)}`, muted.packets - before.packets > 40 && muted.loudnessSum - before.loudnessSum < 0.001],
        [`unmuted for 2 s: loudness ${(unmuted.loudnessSum - muted.loudnessSum).toFixed(4)}`, unmuted.loudnessSum - muted.loudnessSum > 0.1],
        [`the home computer sees the page during the call and not after: ${during}, ${after}`, during === 1 && after === 0],
        ["hanging up tells the service and the home computer", told.includes("session.close") && asked.some(({ path }) => path === "/api/voice/call/end")],
      ];
    },
  },
  "the voice on this computer, not downloaded yet": {
    chromeArgs: fakeMic(recording("missing", { questionAtSecond: 1 })),
    onThisComputer: "not downloaded",
    run: async ({ url, until }) => {
      await until("nothing set up", trouble("nothing-set-up"), 15);
      const { model } = await (await fetch(`${url}/api/voice/local`)).json() as { model: { phase: string } };
      return [[`nothing-set-up, and the voice is still ${model.phase}`, model.phase === "missing"]];
    },
  },
  "the voice on this computer, turn by turn": {
    chromeArgs: fakeMic(recording("turns", { questionAtSecond: 5 })),
    onThisComputer: "downloaded",
    beforeLoad: callTap,
    run: async ({ url, evaluate, until, phases }) => {
      await until("the answer read out", phase("bot"), 40);
      await until("the person's turn again", phase("your-turn"), 30);
      await sleep(500);
      const all = await phases();
      const shown = await evaluate<Array<{ phase: string; words: string; at: number }>>("shown");
      const sentAt = shown.find(({ phase }, at) => phase === "quiet" && shown[at - 1]?.phase === "person")!.at;
      const soundAt = (await evaluate<CallMark[]>("callMarks")).find(({ what, at }) => what === "voice" && at > sentAt)!.at;
      const botAheadOfSoundMs = Math.round(soundAt - shown.find(({ phase }) => phase === "bot")!.at);
      const { bots: [bot] } = await (await fetch(`${url}/api/bots?messages=0`)).json() as { bots: Array<{ threadId: string }> };
      const { messages } = await (await fetch(`${url}/api/threads/${bot!.threadId}/messages`)).json() as { messages: Array<{ role: string; kind: string; text?: string }> };
      const said = messages.find(({ role }) => role === "user")?.text;
      return [
        [`phases: ${all.join(" ")}`, inOrder(all, ["connecting", "your-turn", "person", "quiet", "bot", "your-turn"])],
        [`"bot" shown ${botAheadOfSoundMs} ms before its voice is heard`, Math.abs(botAheadOfSoundMs) < 250],
        [`in the chat: ${said}`, said === QUESTION],
        ["both turns shown", [QUESTION, ANSWER].every((words) => shown.some((moment) => moment.words === words))],
      ];
    },
  },
};

async function startServer(dir: string, staticDir: string, onThisComputer: boolean, env: NodeJS.ProcessEnv) {
  mkdirSync(join(dir, "tmp"), { recursive: true });
  writeFileSync(join(dir, "config.json"), JSON.stringify({
    features: { smartSetupChoices: false, llmThreadTitles: false }, language: "en",
    ...(onThisComputer ? { voice: { callService: "local" } } : {}),
    instances: { claude: {
      driver: "claudeAgent", config: { cli: join(ROOT, "apps/server/testing/fake-claude-cli.ts"), permissionMode: "bypassPermissions" },
      environment: { FAKE_CLAUDE_REPLIES: JSON.stringify([ANSWER]), FAKE_CLAUDE_TOOL_CALLS: "[]" },
    } },
  }));
  const port = await freePortBlock([0, 1]), url = `http://127.0.0.1:${port}`;
  const childEnv = { ...verificationServerEnvironment(process.env, dir, port), ...env, TAKO_STATIC_DIR: staticDir, TAKO_NO_TEST_BOTS: "1" };
  const logFile = `${dir}.log`, log = openSync(logFile, "a", 0o600);
  const child = spawn(process.execPath, verificationServerArgs(childEnv), { cwd: ROOT, env: childEnv, stdio: ["ignore", log, log] });
  closeSync(log);
  for (const deadline = Date.now() + 60_000; ; await sleep(100)) {
    if (await fetch(`${url}/api/health`).then(({ ok }) => ok, () => false)) return { url, stop: () => waitForExit(child, { signal: "SIGTERM" }) };
    if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the server did not start:\n${readFileSync(logFile, "utf8").slice(-2_000)}`);
  }
}

async function hold(name: string, situation: Situation, staticDir: string): Promise<boolean> {
  const lines = [`\n${name}`];
  const cleanups: Array<() => Promise<unknown>> = [];
  let ok = true;
  try {
    const service = await startDeepgramStandIn([]);
    cleanups.unshift(() => service.stop());
    const server = await startServer(join(work, name.replace(/\W+/g, "-")), staticDir, Boolean(situation.onThisComputer), situation.onThisComputer
      ? { TAKO_VOICE_MODELS_DIR: situation.onThisComputer === "downloaded" ? opts.models : join(work, "no-voice") }
      : { ...service.env, TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good });
    cleanups.unshift(server.stop);
    const chrome = await launchPipeChrome(chromePath!, [...situation.chromeArgs, "--autoplay-policy=no-user-gesture-required", "--window-size=1280,800"]);
    cleanups.unshift(() => chrome.close());
    const page = await chrome.page();
    if (situation.after) cleanups.push(situation.after);
    await situation.prepare?.(chrome, server.url);
    await page.beforeLoad(`for (const [name, value] of Object.entries(${JSON.stringify(PRESET)})) localStorage.setItem(name, value); ${WATCH} ${situation.beforeLoad ?? ""}`);
    await page.navigate(server.url);
    const phases = async () => (await page.evaluate<Array<{ phase: string }>>("shown")).map((moment) => moment.phase).filter((phase, at, all) => phase !== all[at - 1]);
    const call: Call = {
      chrome, url: server.url, phases,
      evaluate: (expression) => page.evaluate(expression),
      until: async (what, look, seconds) => {
        for (const deadline = Date.now() + seconds * 1000; Date.now() < deadline; await sleep(50)) if (await page.evaluate<boolean>(`Boolean(${look})`).catch(() => false)) return;
        throw new Error(`never showed ${what}; phases: ${(await phases()).join(" ")}; page: ${(await page.evaluate<string>("document.body.innerText")).slice(0, 300)}`);
      },
      press: async (label) => {
        const button = `[...document.querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.textContent).startsWith(${JSON.stringify(label)}))`;
        await call.until(`a "${label}" button`, button, 30);
        await page.evaluate(`${button}.click()`);
      },
    };
    await call.press("Call ");
    for (const [what, passed] of await situation.run(call)) {
      lines.push(`${passed ? "ok  " : "FAIL"} ${what}`);
      ok &&= passed;
    }
  } catch (error) {
    lines.push(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    ok = false;
  } finally {
    for (const cleanup of cleanups) await cleanup().catch((error: unknown) => lines.push(String(error)));
    console.log(lines.join("\n"));
  }
  return ok;
}

const chosen = Object.entries(SITUATIONS).filter(([name, { onThisComputer }]) => (!positionals.length || positionals.some((part) => name.includes(part))) && (onThisComputer !== "downloaded" || opts.models));
if (!opts.models) console.log("the turn-by-turn call is left out: pass --models DIR, the folder its files were downloaded to");
const ui = opts.ui ?? await buildPage();
const passed = await Promise.all(chosen.map(([name, situation]) => hold(name, situation, ui)));
await removeTempDir(work);
process.exit(passed.every(Boolean) ? 0 : 1);
