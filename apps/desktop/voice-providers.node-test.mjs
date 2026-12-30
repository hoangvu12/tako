import test from "node:test";
import assert from "node:assert/strict";
import { VoiceProviderError, transcribeClip, vocabularyList } from "./voice-providers.mjs";

const wav = new TextEncoder().encode("RIFF recording");
const ok = body => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

function fakeFetch(answers) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const next = typeof answers === "function" ? answers(String(url), init, calls.length) : answers.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}

test("ElevenLabs: multipart to speech-to-text with xi-api-key, model_id and the language", async () => {
  const { fetch, calls } = fakeFetch([ok({ text: " hello there " })]);
  assert.equal(await transcribeClip({ provider: "elevenlabs", wav, key: "k1", language: "en-US", fetch }), "hello there");
  const [{ url, init }] = calls;
  assert.equal(url, "https://api.elevenlabs.io/v1/speech-to-text");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["xi-api-key"], "k1");
  assert.equal(init.body.get("model_id"), "scribe_v3");
  assert.equal(init.body.get("language_code"), "en");
  assert.equal(init.body.get("file").type, "audio/wav");
  assert.equal(init.body.get("file").size, wav.length);
});

test("OpenAI and Groq: Bearer key, model and ISO language to audio/transcriptions", async () => {
  for (const [provider, endpoint, model] of [
    ["openai", "https://api.openai.com/v1/audio/transcriptions", "gpt-transcribe"],
    ["groq", "https://api.groq.com/openai/v1/audio/transcriptions", "whisper-large-v3-turbo"],
  ]) {
    const { fetch, calls } = fakeFetch([ok({ text: "hi" })]);
    assert.equal(await transcribeClip({ provider, wav, key: "k2", language: "pt-BR", fetch }), "hi");
    const [{ url, init }] = calls;
    assert.equal(url, endpoint);
    assert.equal(init.headers.authorization, "Bearer k2");
    assert.equal(init.body.get("model"), model);
    assert.equal(init.body.get("language"), "pt");
    assert.equal(init.body.get("file").name, "audio.wav");
  }
  const { fetch, calls } = fakeFetch([ok({ text: "x" })]);
  await transcribeClip({ provider: "openai", wav, key: "k", model: "whisper-1", fetch });
  assert.equal(calls[0].init.body.get("model"), "whisper-1");
  assert.equal(calls[0].init.body.has("language"), false);
});

test("OpenAI-compatible: the base address, key optional, https only (http only to this computer)", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ text: "local words" }));
  assert.equal(await transcribeClip({ provider: "openai-compatible", wav, baseUrl: "http://127.0.0.1:8000/v1/", fetch }), "local words");
  assert.equal(calls[0].url, "http://127.0.0.1:8000/v1/audio/transcriptions");
  assert.equal(calls[0].init.headers.authorization, undefined);
  await transcribeClip({ provider: "openai-compatible", wav, key: "c", baseUrl: "https://stt.example.com/v1", fetch });
  assert.equal(calls[1].url, "https://stt.example.com/v1/audio/transcriptions");
  assert.equal(calls[1].init.headers.authorization, "Bearer c");
  for (const baseUrl of [undefined, "http://stt.example.com/v1", "ftp://x", "https://user:pw@x.com"]) {
    await assert.rejects(transcribeClip({ provider: "openai-compatible", wav, baseUrl, fetch }), { reason: "not-set-up" });
  }
  assert.equal(calls.length, 2);
});

test("Deepgram: raw WAV to listen with Token auth, the model and language or detection", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ results: { channels: [{ alternatives: [{ transcript: "deep words" }] }] } }));
  assert.equal(await transcribeClip({ provider: "deepgram", wav, key: "dg", language: "en-GB", fetch }), "deep words");
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "https://api.deepgram.com/v1/listen");
  assert.equal(url.searchParams.get("model"), "nova-3");
  assert.equal(url.searchParams.get("language"), "en-GB");
  assert.equal(calls[0].init.headers.authorization, "Token dg");
  assert.equal(calls[0].init.headers["content-type"], "audio/wav");
  assert.equal(calls[0].init.body, wav);
  await transcribeClip({ provider: "deepgram", wav, key: "dg", fetch });
  assert.equal(new URL(calls[1].url).searchParams.get("detect_language"), "true");
});

test("names to listen for: OpenAI-style services get them as the prompt, Deepgram none (its key terms are billed extra)", async () => {
  const vocabulary = ["Juno", "Tako", "GitHub", "Juno", "bad\nname", "x".repeat(41)];
  assert.deepEqual(vocabularyList(vocabulary), ["Juno", "Tako", "GitHub", "bad name"]);
  assert.deepEqual(vocabularyList(["aaaa", "bbbb", "cccc"], 12), ["aaaa", "bbbb"]);
  assert.deepEqual(vocabularyList("Juno"), []);

  const openai = fakeFetch([ok({ text: "hi" })]);
  await transcribeClip({ provider: "openai", wav, key: "sk", vocabulary, fetch: openai.fetch });
  assert.equal(openai.calls[0].init.body.get("prompt"), "Juno, Tako, GitHub, bad name.");
  const bare = fakeFetch([ok({ text: "hi" })]);
  await transcribeClip({ provider: "groq", wav, key: "gsk", fetch: bare.fetch });
  assert.equal(bare.calls[0].init.body.get("prompt"), null);

  const nova3 = fakeFetch([ok({ results: { channels: [{ alternatives: [{ transcript: "hi" }] }] } })]);
  await transcribeClip({ provider: "deepgram", wav, key: "dg", vocabulary, fetch: nova3.fetch });
  assert.deepEqual(new URL(nova3.calls[0].url).searchParams.getAll("keyterm"), []);
});

test("AssemblyAI: upload, create, poll until completed", async () => {
  let polls = 0;
  const { fetch, calls } = fakeFetch((url) => {
    if (url.endsWith("/v2/upload")) return ok({ upload_url: "https://cdn.assemblyai.com/upload/abc" });
    if (url.endsWith("/v2/transcript")) return ok({ id: "t-1", status: "queued" });
    polls += 1;
    return ok(polls < 2 ? { id: "t-1", status: "processing" } : { id: "t-1", status: "completed", text: "assembled" });
  });
  assert.equal(await transcribeClip({ provider: "assemblyai", wav, key: "aa", language: "de", fetch }), "assembled");
  assert.equal(calls[0].init.headers.authorization, "aa");
  assert.equal(calls[0].init.body, wav);
  const created = JSON.parse(calls[1].init.body);
  assert.equal(created.audio_url, "https://cdn.assemblyai.com/upload/abc");
  assert.equal(created.language_code, "de");
  assert.deepEqual(created.speech_models, ["universal-3-5-pro", "universal-2"]);
  assert.equal(calls[2].url, "https://api.assemblyai.com/v2/transcript/t-1");
  assert.equal(calls.length, 4);
});

test("AssemblyAI: an error status is a service failure", async () => {
  const { fetch } = fakeFetch((url) => {
    if (url.endsWith("/upload")) return ok({ upload_url: "u" });
    if (url.endsWith("/transcript")) return ok({ id: "t2" });
    return ok({ status: "error", error: "audio too short" });
  });
  await assert.rejects(transcribeClip({ provider: "assemblyai", wav, key: "aa", fetch }), (error) => error.reason === "service" && /audio too short/.test(error.message));
});

test("Sarvam AI: multipart to speech-to-text with api-subscription-key, saaras:v4, transcribe mode and language mapping", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ transcript: " namaste world " }));
  assert.equal(await transcribeClip({ provider: "sarvam", wav, key: "sv-key", language: "en-US", fetch }), "namaste world");
  const [{ url, init }] = calls;
  assert.equal(url, "https://api.sarvam.ai/speech-to-text");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["api-subscription-key"], "sv-key");
  assert.equal(init.headers.authorization, undefined);
  assert.equal(init.body.get("model"), "saaras:v4");
  assert.equal(init.body.get("mode"), "transcribe");
  assert.equal(init.body.get("language_code"), "en-IN");
  assert.equal(init.body.get("file").type, "audio/wav");
  assert.equal(init.body.get("file").size, wav.length);

  for (const [language, expected] of [
    ["hi-IN", "hi-IN"],
    ["or-IN", "od-IN"],
    ["mr", "mr-IN"],
    ["fr-FR", "unknown"],
    [undefined, "unknown"],
  ]) {
    await transcribeClip({ provider: "sarvam", wav, key: "sv-key", language, model: "saaras:v3", fetch });
    const latest = calls.at(-1).init.body;
    assert.equal(latest.get("model"), "saaras:v3");
    assert.equal(latest.get("language_code"), expected);
  }
});

test("failures map to bad-key, rate-limited, network and service; the key never shows in a message", async () => {
  const cases = [
    [new Response("{}", { status: 401 }), "bad-key"],
    [new Response("{}", { status: 403 }), "bad-key"],
    [new Response(JSON.stringify({ error: { message: "slow down" } }), { status: 429 }), "rate-limited"],
    [new Response("oops", { status: 500 }), "service"],
    [new TypeError("fetch failed"), "network"],
  ];
  for (const [answer, reason] of cases) {
    const { fetch } = fakeFetch([answer]);
    await assert.rejects(transcribeClip({ provider: "openai", wav, key: "secret-key-123", fetch }), (error) => {
      assert.ok(error instanceof VoiceProviderError);
      assert.equal(error.reason, reason);
      assert.doesNotMatch(error.message, /secret-key-123/);
      return true;
    });
  }
  await assert.rejects(transcribeClip({ provider: "openai", wav, fetch: fakeFetch([]).fetch }), { reason: "not-set-up" });
  await assert.rejects(transcribeClip({ provider: "whisper-cpp", wav }), { reason: "not-set-up" });
});

test("an abort stays an abort, not a network failure", async () => {
  const controller = new AbortController();
  controller.abort();
  const fetch = async (_url, init) => { init.signal.throwIfAborted(); };
  await assert.rejects(transcribeClip({ provider: "groq", wav, key: "g", fetch, signal: controller.signal }), { name: "AbortError" });
});

test("Soniox: upload, transcribe by file id with the language as a hint, poll, read the text, then drop both", async () => {
  const { fetch, calls } = fakeFetch((url, init) => {
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/v1/files")) return ok({ id: "f-1" });
    if (url.endsWith("/v1/transcriptions")) return ok({ id: "t-1", status: "queued" });
    if (url.endsWith("/transcriptions/t-1")) return ok({ id: "t-1", status: "completed" });
    if (url.endsWith("/transcriptions/t-1/transcript")) return ok({ id: "t-1", text: " ola mundo ", tokens: [] });
    return new Response("{}", { status: 404 });
  });
  assert.equal(await transcribeClip({ provider: "soniox", wav, key: "sx", language: "pt-BR", fetch }), "ola mundo");
  await new Promise(resolve => setTimeout(resolve, 0));
  const [upload, create] = calls;
  assert.equal(upload.url, "https://api.soniox.com/v1/files");
  assert.equal(upload.init.headers.authorization, "Bearer sx");
  assert.equal(upload.init.body.get("file").size, wav.length);
  assert.deepEqual(JSON.parse(create.init.body), { model: "stt-async-v6", file_id: "f-1", language_hints: ["pt"] });
  assert.deepEqual(calls.filter(call => call.init.method === "DELETE").map(call => call.url),
    ["https://api.soniox.com/v1/transcriptions/t-1", "https://api.soniox.com/v1/files/f-1"]);
});

test("Soniox: a failed transcription is a service failure, without the service's own words, and the file is still dropped", async () => {
  const { fetch, calls } = fakeFetch((url, init) => {
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/v1/files")) return ok({ id: "f-2" });
    if (url.endsWith("/v1/transcriptions")) return ok({ id: "t-2", status: "processing" });
    return ok({ id: "t-2", status: "error", error_message: "audio decode failed" });
  });
  await assert.rejects(transcribeClip({ provider: "soniox", wav, key: "sx", fetch }), (error) => {
    assert.equal(error.reason, "service");
    assert.doesNotMatch(error.message, /decode/);
    return true;
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(calls.some(call => call.init.method === "DELETE" && call.url.endsWith("/v1/files/f-2")));
});

test("a refusal gives one plain sentence, without the service's own words", async () => {
  const body = { detail: { status: "invalid_audio", message: "Audio file too short, minimum is 100ms" } };
  const { fetch } = fakeFetch([new Response(JSON.stringify(body), { status: 400 })]);
  await assert.rejects(transcribeClip({ provider: "elevenlabs", wav, key: "k", fetch }), (error) => {
    assert.equal(error.reason, "service");
    assert.equal(error.message, "ElevenLabs could not hear that.");
    return true;
  });
});
