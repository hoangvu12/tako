import { datedShelf } from "./models.ts";

/** developers.openai.com/api/docs/guides/live-conversations, read 2026-12-26. OpenAI's own list names every model of the account and not what each is for. */
export const OPENAI_ANSWERING = datedShelf(
  { id: "gpt-live-1.2", name: "GPT-Live 1.2" },
  { id: "gpt-live-1.1", name: "GPT-Live 1.1" },
  { id: "gpt-live-1", name: "GPT-Live 1" },
);

/** developers.openai.com/api/docs/guides/realtime-transcription, read 2026-12-26. */
export const OPENAI_HEARING = datedShelf(
  { id: "gpt-live-transcribe", name: "GPT-Live Transcribe" },
  { id: "gpt-transcribe", name: "GPT Transcribe" },
  { id: "gpt-realtime-whisper", name: "GPT Realtime Whisper" },
);

/** One of these is the error's code when the model is the reason (developers.openai.com/api/docs/guides/live-conversations and /error-codes, read 2026-12-26). */
export const isAboutTheModel = (code: string | undefined): boolean => code === "invalid_model" || code === "model_not_found";
