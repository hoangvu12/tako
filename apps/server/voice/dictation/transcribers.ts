import { setTimeout as wait } from "node:timers/promises";

import type { ModelStore } from "../../local-voice/models.ts";
import { DEFAULT_HEAR_MODEL } from "../../local-voice/models.ts";
import type { VoiceProcess } from "../../local-voice/voice-process.ts";
import { decodeWav } from "../../local-voice/wav.ts";
import { CallRefused } from "../contract.ts";
import { refusedBy } from "../service-socket.ts";
import { languageOf } from "./live-line.ts";
import type { Transcribe } from "./pieces.ts";

const RATE = 16_000;
const SONIOX_ASK_MS = 300;

async function answerOf<Answer>(url: string, init: RequestInit): Promise<Answer> {
  const response = await fetch(url, { ...init, redirect: "error" }).catch(() => { throw new CallRefused("network", "no answer"); });
  if (!response.ok) {
    await response.body?.cancel();
    throw new CallRefused(refusedBy(response.status), `HTTP ${response.status}`);
  }
  return await response.json().catch(() => { throw new CallRefused("service", "unreadable answer"); }) as Answer;
}

const recording = (wav: Uint8Array, fields: Record<string, string>): FormData => {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(wav)], { type: "audio/wav" }), "audio.wav");
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  return form;
};

/** The way OpenAI's /audio/transcriptions is asked, which Groq and most speech servers take too. */
export const openAiStyle = (server: () => { url: string; model: string }): Transcribe => async (wav, { key, language, vocabulary }, signal) => {
  const { url, model } = server(), spoken = languageOf(language);
  const { text = "" } = await answerOf<{ text?: string }>(`${url.replace(/\/+$/, "")}/audio/transcriptions`, {
    method: "POST", signal,
    headers: key ? { authorization: `Bearer ${key}` } : {},
    body: recording(wav, {
      model, response_format: "json",
      ...(spoken ? { language: spoken } : {}),
      // Whisper reads the prompt as what was said before, so names come out spelled this way.
      ...(vocabulary.length ? { prompt: `${vocabulary.join(", ")}.` } : {}),
    }),
  });
  return text;
};

/** docs.sarvam.ai/api-reference-docs/speech-to-text: Indian languages, each with its country. */
const SARVAM_LANGUAGES = "en hi bn kn ml mr od pa ta te gu as ur ne kok ks sd sa sat mni brx mai doi".split(" ");

export const sarvam = (apiUrl: string): Transcribe => async (wav, { key, language }, signal) => {
  const spoken = languageOf(language) ?? "";
  const { transcript = "" } = await answerOf<{ transcript?: string }>(`${apiUrl}/speech-to-text`, {
    method: "POST", signal,
    headers: { "api-subscription-key": key },
    body: recording(wav, { model: "saaras:v4", mode: "transcribe", language_code: SARVAM_LANGUAGES.includes(spoken) ? `${spoken}-IN` : "unknown" }),
  });
  return transcript;
};

export const soniox = (apiUrl: string): Transcribe => async (wav, { key, language }, signal) => {
  const headers = { authorization: `Bearer ${key}` }, spoken = languageOf(language);
  const ask = <Answer>(path: string, init: RequestInit = {}) => answerOf<Answer>(`${apiUrl}${path}`, { ...init, signal, headers: { ...headers, ...init.headers } });
  const made: string[] = [];
  try {
    const { id: file } = await ask<{ id: string }>("/files", { method: "POST", body: recording(wav, {}) });
    made.unshift(`/files/${file}`);
    const { id } = await ask<{ id: string }>("/transcriptions", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "stt-async-v6", file_id: file, ...(spoken ? { language_hints: [spoken] } : {}) }),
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
  models: ModelStore;
  /** The model for many languages, when it is on this computer. */
  parakeet: ModelStore;
  engine: Pick<VoiceProcess, "transcribe">;
}

export const local = ({ models, parakeet, engine }: LocalHearing): Transcribe => async (wav) => {
  const model = parakeet.ready("hear") ? "parakeet-v3" : models.ready("hear") ? DEFAULT_HEAR_MODEL : null;
  if (!model) throw new CallRefused("service", "nothing on this computer hears yet");
  return engine.transcribe(decodeWav(wav, RATE), model);
};
