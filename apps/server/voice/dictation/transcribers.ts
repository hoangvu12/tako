import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

import type { LocalShelf } from "../../local-voice/shelf.ts";
import type { VoiceProcess } from "../../local-voice/voice-process.ts";
import { decodeWav } from "../../local-voice/wav.ts";
import { CallRefused } from "../contract.ts";
import { publishedCode, ISO_639_1, SARVAM_LANGUAGES, SONIOX_LANGUAGES } from "../languages.ts";
import { datedShelf } from "../models.ts";
import { refusedBy } from "../service-socket.ts";
import { wordsWithin } from "../words.ts";
import type { Transcribe, TryOut } from "./pieces.ts";

export const GROQ_HEARING = datedShelf({ id: "whisper-large-v3-turbo", name: "Whisper Large v3 Turbo" });
export const SARVAM_HEARING = datedShelf({ id: "saaras:v4", name: "Saaras v4" });
export const SONIOX_HEARING = datedShelf({ id: "stt-async-v6", name: "Soniox STT Async v6" });

const RATE = 16_000;
const SONIOX_ASK_MS = 300;
/** Whisper reads only the last 224 tokens of a prompt. */
const PROMPT_LIMIT = { chars: 600 };

async function answerOf<Answer>(url: string, init: RequestInit): Promise<Answer> {
  const response = await fetch(url, { ...init, redirect: "error" }).catch(() => { throw new CallRefused("network", "no answer"); });
  if (!response.ok) {
    await response.body?.cancel();
    throw new CallRefused(refusedBy(response.status), `HTTP ${response.status}`);
  }
  return await response.json().catch(() => { throw new CallRefused("service", "unreadable answer"); }) as Answer;
}

async function refuseWrongKey(url: string, headers: Record<string, string>, signal: AbortSignal, isWrongKey: (status: number, said: string) => boolean = (status) => status === 401): Promise<void> {
  const response = await fetch(url, { headers, signal, redirect: "error" }).catch(() => { throw new CallRefused("network", "no answer"); });
  const { status } = response, said = await response.text().catch(() => "");
  if (isWrongKey(status, said)) throw new CallRefused("refused", `HTTP ${status}`);
  if (status === 402) throw new CallRefused("allowance", `HTTP ${status}`);
}

const recording = (wav: Uint8Array, fields: Record<string, string>): FormData => {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(wav)], { type: "audio/wav" }), "audio.wav");
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
};

const bearer = (key: string): Record<string, string> => key ? { authorization: `Bearer ${key}` } : {};

export const openAiStyleKey = ({ url, key: own }: { url: string; key?: string }): TryOut => ({ key }, signal) =>
  refuseWrongKey(`${url.replace(/\/+$/, "")}/models`, bearer(own ?? key), signal);

export const openAiStyle = ({ url, model, key: own }: { url: string; model: string; key?: string }): Transcribe => async (wav, { key: given, language, vocabulary }, signal) => {
  const key = own ?? given, spoken = publishedCode(ISO_639_1, language), words = wordsWithin(vocabulary, PROMPT_LIMIT);
  const { text = "" } = await answerOf<{ text?: string }>(`${url.replace(/\/+$/, "")}/audio/transcriptions`, {
    method: "POST", signal,
    headers: bearer(key),
    body: recording(wav, {
      model, response_format: "json",
      ...(spoken ? { language: spoken } : {}),
      // Whisper reads the prompt as what was said before, so names come out spelled this way.
      ...(words.length ? { prompt: `${words.join(", ")}.` } : {}),
    }),
  });
  return text;
};

/** Sarvam has no request that only checks a key. Asked about a job nobody made, it answers a wrong key with 403 `invalid_api_key_error`
 * and any other with 400 (docs.sarvam.ai/api/getting-started/errors-troubleshooting, read 2026-12-28). */
export const sarvamKey = (apiUrl: string): TryOut => ({ key }, signal) =>
  refuseWrongKey(`${apiUrl}/speech-to-text/job/v1/${randomUUID()}/status`, { "api-subscription-key": key }, signal, (status, said) => status === 401 || (status === 403 && said.includes("invalid_api_key")));

export const sarvam = (apiUrl: string): Transcribe => async (wav, { key, language }, signal) => {
  const { transcript = "" } = await answerOf<{ transcript?: string }>(`${apiUrl}/speech-to-text`, {
    method: "POST", signal,
    headers: { "api-subscription-key": key },
    body: recording(wav, { model: SARVAM_HEARING.recommended.id, mode: "transcribe", language_code: publishedCode(SARVAM_LANGUAGES, language) ?? "unknown" }),
  });
  return transcript;
};

/** docs.soniox.com/stt/api-reference/models/get_models, read 2026-12-28. */
export const sonioxKey = (apiUrl: string): TryOut => ({ key }, signal) => refuseWrongKey(`${apiUrl}/models`, bearer(key), signal);

export const soniox = (apiUrl: string): Transcribe => async (wav, { key, language }, signal) => {
  const headers = bearer(key), spoken = publishedCode(SONIOX_LANGUAGES, language);
  const ask = <Answer>(path: string, init: RequestInit = {}) => answerOf<Answer>(`${apiUrl}${path}`, { ...init, signal, headers: { ...headers, ...init.headers } });
  const made: string[] = [];
  try {
    const { id: file } = await ask<{ id: string }>("/files", { method: "POST", body: recording(wav, {}) });
    made.unshift(`/files/${file}`);
    const { id } = await ask<{ id: string }>("/transcriptions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: SONIOX_HEARING.recommended.id, file_id: file, ...(spoken ? { language_hints: [spoken] } : {}) }),
    });
    made.unshift(`/transcriptions/${id}`);
    for (;;) {
      const { status } = await ask<{ status: string }>(`/transcriptions/${id}`);
      if (status === "completed") break;
      if (status === "error") throw new CallRefused("service", "transcription error");
      await wait(SONIOX_ASK_MS, undefined, { signal });
    }
    return (await ask<{ text?: string }>(`/transcriptions/${id}/transcript`)).text ?? "";
  } finally {
    // Soniox keeps a recording, and counts it against the account, until it is deleted.
    void (async () => { for (const path of made) await fetch(`${apiUrl}${path}`, { method: "DELETE", headers }).catch(() => {}); })();
  }
};

export interface LocalHearing {
  engine: Pick<VoiceProcess, "transcribe">;
  peel: Pick<VoiceProcess, "transcribe">;
  shelf?: LocalShelf;
}

export const local = (engine: Pick<VoiceProcess, "transcribe">): Transcribe => async (wav, { vocabulary }) => engine.transcribe(decodeWav(wav, RATE), vocabulary);

export const loadsLocal = (engine: Pick<VoiceProcess, "transcribe">): TryOut => async () => { await engine.transcribe(new Float32Array(RATE)); };
