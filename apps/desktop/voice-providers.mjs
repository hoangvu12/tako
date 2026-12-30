// Speech-to-text requests to the services in voice-catalog.mjs.
import { VOICE_PROVIDER_INFO, voiceProviderModel } from "./voice-catalog.mjs";

export class VoiceProviderError extends Error {
  constructor(reason, message, status) {
    super(message);
    this.name = "VoiceProviderError";
    this.reason = reason;
    if (status !== undefined) this.status = status;
  }
}

const ASSEMBLY_POLL_MS = 600;
const ASSEMBLY_MAX_MS = 90_000;
const SONIOX_POLL_MS = 300;
const SONIOX_MAX_MS = 90_000;
const MESSAGE_MAX = 300;

const isAbort = (error) => error?.name === "AbortError" || error?.name === "TimeoutError";

/** The language part of a BCP 47 tag ("pt-BR" -> "pt"), for services that take ISO 639 codes. */
const languageOf = (tag) => {
  const primary = typeof tag === "string" ? tag.trim().split(/[-_]/)[0].toLowerCase() : "";
  return /^[a-z]{2,3}$/.test(primary) ? primary : "";
};

const SARVAM_LANGUAGES = new Set([
  "en", "hi", "bn", "kn", "ml", "mr", "od", "pa", "ta", "te", "gu",
  "as", "ur", "ne", "kok", "ks", "sd", "sa", "sat", "mni", "brx", "mai", "doi",
]);

/** Sarvam Saaras takes `*-IN` BCP 47 codes (`od-IN` for Odia, `en-IN` for English) or `unknown` to auto-detect. */
function sarvamLanguage(tag) {
  const primary = languageOf(tag);
  if (primary === "or") return "od-IN";
  if (SARVAM_LANGUAGES.has(primary)) return `${primary}-IN`;
  return "unknown";
}

/** One fetch with the shared failure mapping; returns the Response only when it is ok. */
async function send(doFetch, url, init, service) {
  let response;
  try {
    response = await doFetch(url, init);
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new VoiceProviderError("network", `Could not reach ${service}.`);
  }
  if (response.ok) return response;
  await response.text().catch(() => {});
  const status = response.status;
  throw status === 401 || status === 403 ? new VoiceProviderError("bad-key", `${service} did not accept the key.`, status)
    : status === 429 ? new VoiceProviderError("rate-limited", `${service} is busy or out of credit right now.`, status)
      : new VoiceProviderError("service", `${service} could not hear that.`, status);
}

/** A short readable reason, never the service's whole answer. */
function serviceMessage(said) {
  const message = typeof said === "string" ? said.replace(/\s+/g, " ").trim() : "";
  return message.length > MESSAGE_MAX ? `${message.slice(0, MESSAGE_MAX)}…` : message;
}

async function json(response, service) {
  try {
    return await response.json();
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new VoiceProviderError("service", `${service} sent an answer that could not be read.`);
  }
}

const wavBlob = (wav) => new Blob([wav], { type: "audio/wav" });

/** Names to listen for, as the services that take hints want them: plain words, the person's own first. */
export function vocabularyList(vocabulary, maxChars = 600) {
  if (!Array.isArray(vocabulary)) return [];
  const out = [];
  let used = 0;
  for (const raw of vocabulary) {
    const term = typeof raw === "string" ? raw.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim() : "";
    if (!term || term.length > 40 || out.includes(term)) continue;
    if (used + term.length + 2 > maxChars) break;
    out.push(term);
    used += term.length + 2;
  }
  return out;
}

function openAiStyle(url, { wav, key, model, language, vocabulary }) {
  const form = new FormData();
  form.append("file", wavBlob(wav), "audio.wav");
  form.append("model", model);
  form.append("response_format", "json");
  const lang = languageOf(language);
  if (lang) form.append("language", lang);
  // Whisper-style models read the prompt as earlier words of the same recording: the names come out spelled this way
  const names = vocabularyList(vocabulary);
  if (names.length) form.append("prompt", `${names.join(", ")}.`);
  return { url, init: { method: "POST", headers: key ? { authorization: `Bearer ${key}` } : {}, body: form } };
}

/** The service's base address with no trailing slash; only https, or http to this computer. */
function compatBase(baseUrl) {
  let url;
  try {
    url = new URL(String(baseUrl ?? "").trim());
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  if (url.username || url.password) return null;
  return url.href.replace(/\/+$/, "");
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? abortError());
  const timer = setTimeout(() => {
    signal?.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  const onAbort = () => {
    clearTimeout(timer);
    reject(signal.reason ?? abortError());
  };
  signal?.addEventListener("abort", onAbort, { once: true });
});

function abortError() {
  const error = new Error("The request was stopped.");
  error.name = "AbortError";
  return error;
}

async function assemblyAi({ wav, key, model, language, signal }, doFetch) {
  const service = "AssemblyAI";
  const base = "https://api.assemblyai.com/v2";
  const upload = await send(doFetch, `${base}/upload`, {
    method: "POST", headers: { authorization: key, "content-type": "application/octet-stream" }, body: wav, signal,
  }, service);
  const { upload_url: audioUrl } = await json(upload, service);
  if (typeof audioUrl !== "string") throw new VoiceProviderError("service", `${service} did not take the recording.`);
  const lang = languageOf(language);
  const created = await send(doFetch, `${base}/transcript`, {
    method: "POST",
    headers: { authorization: key, "content-type": "application/json" },
    // universal-2 hears the languages the newer model does not
    body: JSON.stringify({ audio_url: audioUrl, speech_models: model === "universal-2" ? [model] : [model, "universal-2"], ...(lang ? { language_code: lang } : { language_detection: true }), punctuate: true, format_text: true }),
    signal,
  }, service);
  const { id } = await json(created, service);
  if (typeof id !== "string" || !/^[\w-]+$/.test(id)) throw new VoiceProviderError("service", `${service} did not start the transcript.`);
  const started = Date.now();
  for (;;) {
    const polled = await send(doFetch, `${base}/transcript/${id}`, { method: "GET", headers: { authorization: key }, signal }, service);
    const body = await json(polled, service);
    if (body?.status === "completed") return typeof body.text === "string" ? body.text : "";
    if (body?.status === "error") throw new VoiceProviderError("service", `${service} could not hear it. ${serviceMessage(body.error)}`.trim());
    if (Date.now() - started > ASSEMBLY_MAX_MS) throw new VoiceProviderError("service", `${service} took too long.`);
    await sleep(ASSEMBLY_POLL_MS, signal);
  }
}

/** Soniox's async API: the clip is uploaded as a file, transcribed by id, then both are deleted, since Soniox keeps
 * them (and counts them against the account's storage) until they are. */
async function soniox({ wav, key, model, language, signal }, doFetch) {
  const service = "Soniox";
  const base = "https://api.soniox.com/v1";
  const auth = { authorization: `Bearer ${key}` };
  const form = new FormData();
  form.append("file", wavBlob(wav), "audio.wav");
  const uploaded = await json(await send(doFetch, `${base}/files`, { method: "POST", headers: auth, body: form, signal }, service), service);
  const fileId = uploaded?.id;
  if (typeof fileId !== "string" || !/^[\w-]+$/.test(fileId)) throw new VoiceProviderError("service", `${service} did not take the recording.`);
  let transcriptionId = null;
  try {
    const lang = languageOf(language);
    const created = await json(await send(doFetch, `${base}/transcriptions`, {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ model, file_id: fileId, ...(lang ? { language_hints: [lang] } : {}) }),
      signal,
    }, service), service);
    const id = created?.id;
    if (typeof id !== "string" || !/^[\w-]+$/.test(id)) throw new VoiceProviderError("service", `${service} did not start the transcript.`);
    transcriptionId = id;
    const started = Date.now();
    for (let status = created.status; status !== "completed";) {
      if (status === "error") throw new VoiceProviderError("service", `${service} could not hear that.`);
      if (Date.now() - started > SONIOX_MAX_MS) throw new VoiceProviderError("service", `${service} took too long.`);
      await sleep(SONIOX_POLL_MS, signal);
      const polled = await json(await send(doFetch, `${base}/transcriptions/${id}`, { method: "GET", headers: auth, signal }, service), service);
      status = polled?.status;
    }
    const transcript = await json(await send(doFetch, `${base}/transcriptions/${id}/transcript`, { method: "GET", headers: auth, signal }, service), service);
    return typeof transcript?.text === "string" ? transcript.text : "";
  } finally {
    // best effort and never waited on: a failed delete leaves a file Soniox removes on its own schedule
    const drop = (url) => Promise.resolve().then(() => doFetch(url, { method: "DELETE", headers: auth })).catch(() => {});
    void (transcriptionId ? drop(`${base}/transcriptions/${transcriptionId}`) : Promise.resolve()).then(() => drop(`${base}/files/${fileId}`));
  }
}

/** One clip's words through one service's batch endpoint. */
export async function transcribeClip(request) {
  const { provider, wav, signal } = request ?? {};
  const info = VOICE_PROVIDER_INFO[provider];
  if (!info || provider === "whisper-cpp" || provider === "local") throw new VoiceProviderError("not-set-up", "This speech service is not available here.");
  if (!(wav instanceof Uint8Array)) throw new TypeError("wav must be a Uint8Array");
  const key = typeof request.key === "string" ? request.key.trim() : "";
  if (info.key === "required" && !key) throw new VoiceProviderError("not-set-up", `Add your ${info.name} key in Settings > Voice first.`);
  const doFetch = request.fetch ?? globalThis.fetch;
  const model = voiceProviderModel(provider, request.model);
  const service = info.name;
  const parts = { wav, key, model, language: request.language, vocabulary: request.vocabulary, signal };

  if (provider === "assemblyai") return (await assemblyAi(parts, doFetch)).trim();
  if (provider === "soniox") return (await soniox(parts, doFetch)).trim();

  let url, init;
  if (provider === "openai") ({ url, init } = openAiStyle("https://api.openai.com/v1/audio/transcriptions", parts));
  else if (provider === "groq") ({ url, init } = openAiStyle("https://api.groq.com/openai/v1/audio/transcriptions", parts));
  else if (provider === "openai-compatible") {
    const base = compatBase(request.baseUrl);
    if (!base) throw new VoiceProviderError("not-set-up", "Add the service's address (https) in Settings > Voice first.");
    ({ url, init } = openAiStyle(`${base}/audio/transcriptions`, parts));
  } else if (provider === "elevenlabs") {
    const form = new FormData();
    form.append("file", wavBlob(wav), "audio.wav");
    form.append("model_id", model);
    form.append("tag_audio_events", "false");
    const lang = languageOf(request.language);
    if (lang) form.append("language_code", lang);
    url = "https://api.elevenlabs.io/v1/speech-to-text";
    init = { method: "POST", headers: { "xi-api-key": key }, body: form };
  } else if (provider === "deepgram") {
    const query = new URLSearchParams({ model, smart_format: "true", punctuate: "true" });
    const tag = typeof request.language === "string" ? request.language.trim() : "";
    if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(tag)) query.set("language", tag);
    else query.set("detect_language", "true");
    url = `https://api.deepgram.com/v1/listen?${query}`;
    init = { method: "POST", headers: { authorization: `Token ${key}`, "content-type": "audio/wav" }, body: wav };
  } else if (provider === "sarvam") {
    const form = new FormData();
    form.append("file", wavBlob(wav), "audio.wav");
    form.append("model", model);
    form.append("mode", "transcribe");
    form.append("language_code", sarvamLanguage(request.language));
    url = "https://api.sarvam.ai/speech-to-text";
    init = { method: "POST", headers: { "api-subscription-key": key }, body: form };
  } else {
    throw new VoiceProviderError("not-set-up", "This speech service is not available here.");
  }

  const response = await send(doFetch, url, { ...init, signal }, service);
  const body = await json(response, service);
  const text = provider === "deepgram"
    ? body?.results?.channels?.[0]?.alternatives?.[0]?.transcript
    : provider === "sarvam"
      ? body?.transcript
      : body?.text;
  return typeof text === "string" ? text.trim() : "";
}
