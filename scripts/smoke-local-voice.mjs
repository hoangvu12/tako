import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const { values: opts, positionals: [app] } = parseArgs({
  allowPositionals: true,
  options: { recording: { type: "string" }, words: { type: "string" }, spoken: { type: "string" } },
});
if (!app || Boolean(opts.recording) !== Boolean(opts.words)) {
  throw new Error("usage: node scripts/smoke-local-voice.mjs <the packaged app> [--recording FILE.wav --words 'what it says'] [--spoken FILE.wav]");
}

const LINE = "Sure, you have two meetings tomorrow, the first one at ten thirty.";
const MB = 1_000_000;
const work = mkdtempSync(path.join(tmpdir(), "tako-local-voice-"));
const models = path.join(work, "voice");
const words = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
const bytesIn = (dir) => existsSync(dir)
  ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).reduce((sum, entry) => sum + statSync(path.join(entry.parentPath, entry.name)).size, 0)
  : 0;

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((ready) => server.once("listening", ready));
  const { port } = server.address();
  await new Promise((closed) => server.close(closed));
  return port;
}

async function until(what, look, seconds) {
  for (const deadline = Date.now() + seconds * 1000; Date.now() < deadline; await sleep(250)) {
    const found = await look();
    if (found) return found;
  }
  throw new Error(`waited ${seconds} s for ${what}`);
}

async function openPage(port) {
  const { webSocketDebuggerUrl } = await until("the app's page", async () => {
    const targets = await fetch(`http://127.0.0.1:${port}/json`).then((answer) => answer.json(), () => []);
    return targets.find(({ type, url }) => type === "page" && url.startsWith("http://127.0.0.1:"));
  }, 120);
  const socket = new WebSocket(webSocketDebuggerUrl);
  await new Promise((open, refused) => { socket.onopen = open; socket.onerror = refused; });
  let calls = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    waiting.get(id)?.(error ?? result);
    waiting.delete(id);
  };
  return async (expression) => {
    const id = ++calls;
    const answered = new Promise((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    const { result, exceptionDetails, message } = await answered;
    if (!result || exceptionDetails) throw new Error(message ?? exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
}

const debugPort = await freePort();
const child = spawn(app, [`--remote-debugging-port=${debugPort}`, "--use-mock-keychain", "--password-store=basic", `--user-data-dir=${path.join(work, "window")}`], {
  env: { ...process.env, TAKO_DATA_DIR: path.join(work, "data"), TAKO_VOICE_MODELS_DIR: models, TAKO_NO_TEST_BOTS: "1" },
  stdio: "inherit",
});

try {
  const inPage = await openPage(debugPort);
  const ask = (method, address, body) => inPage(`fetch(${JSON.stringify(address)}, { method: ${JSON.stringify(method)}, headers: { "content-type": "application/json" }, body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"} }).then(async (answer) => ({ status: answer.status, body: await answer.json() }))`);
  const voice = async () => (await ask("GET", "/api/voice/local")).body;
  const say = (text) => inPage(`fetch("/api/voice/local/speak", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ text }))} }).then(async (answer) => answer.ok ? new Uint8Array(await answer.arrayBuffer()).toBase64() : Promise.reject(new Error(await answer.text())))`).then((sound) => Buffer.from(sound, "base64"));
  const hear = (wav) => inPage(`fetch("/api/voice/local/transcribe", { method: "POST", headers: { "content-type": "audio/wav" }, body: Uint8Array.fromBase64(${JSON.stringify(wav.toString("base64"))}) }).then(async (answer) => answer.ok ? (await answer.json()).text : Promise.reject(new Error(await answer.text())))`);
  const downloading = (enough) => until("the download", async () => {
    const { model } = await voice();
    assert.notEqual(model.phase, "failed", model.error);
    return model.phase === "downloading" && model.received >= enough && model;
  }, 60);

  const { available, size, model } = await until("the voice's own answer", () => voice().catch(() => null), 60);
  assert.equal(available, true, "the app says the voice can't run here");
  assert.equal(model.phase, "missing");
  await sleep(3_000);
  assert.equal(bytesIn(models), 0, "something was downloaded before anyone asked");
  console.log(`available, nothing downloaded; the download is ${size / MB} MB`);

  await ask("POST", "/api/voice/local/prepare", {});
  const { received, total } = await downloading(1);
  assert.equal(total, size);
  const cancelled = await ask("POST", "/api/voice/local/cancel");
  assert.equal(cancelled.body.model.phase, "missing");
  assert.equal(bytesIn(models), 0);
  console.log(`cancelled at ${received} of ${total} bytes: nothing left on disk`);

  const asked = performance.now();
  await ask("POST", "/api/voice/local/prepare", {});
  let shown = 0;
  await until("the whole download", async () => {
    const { model: now } = await voice();
    assert.notEqual(now.phase, "failed", now.error);
    if (now.phase === "downloading" && now.received - shown > 20 * MB) console.log(`${Math.round((shown = now.received) / MB)} of ${Math.round(now.total / MB)} MB`);
    return now.phase === "ready";
  }, 600);
  console.log(`downloaded in ${Math.round((performance.now() - asked) / 1000)} s, ${Math.round(bytesIn(models) / MB)} MB on disk`);

  const before = performance.now();
  const spoken = await say(LINE);
  console.log(`said ${((spoken.length - 44) / 48_000).toFixed(1)} s of sound in ${Math.round(performance.now() - before)} ms`);
  if (opts.spoken) writeFileSync(opts.spoken, spoken);
  const heard = await hear(spoken);
  console.log(`heard itself say: ${heard}`);
  assert.match(words(heard), /two meetings tomorrow/);
  if (opts.recording) {
    const said = await hear(readFileSync(opts.recording));
    console.log(`heard in the recording: ${said}`);
    assert.equal(words(said), words(opts.words));
  }

  const removed = await ask("DELETE", "/api/voice/local");
  assert.equal(removed.status, 200, JSON.stringify(removed.body));
  assert.equal(bytesIn(models), 0);
  console.log("removed: nothing left on disk");
} finally {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill();
  await sleep(2_000);
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
