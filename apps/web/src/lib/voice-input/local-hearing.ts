import { VoiceProviderError } from "../../../../desktop/voice-providers.mjs";

/** One piece of dictation (16 kHz mono WAV) heard by this computer's own speech model. */
export async function transcribeHere(wav: Uint8Array, signal: AbortSignal): Promise<string> {
  let res: Response;
  try {
    res = await fetch("/api/voice/local/transcribe", {
      method: "POST",
      headers: { "content-type": "audio/wav" },
      body: wav as unknown as BodyInit,
      signal,
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") throw error;
    throw new VoiceProviderError("network", "This computer's speech model could not be reached.");
  }
  if (res.status === 409) throw new VoiceProviderError("not-set-up", "Download the speech model in Settings > Voice first.", 409);
  if (!res.ok) throw new VoiceProviderError("service", "This computer's speech model could not hear that.", res.status);
  const body = (await res.json().catch(() => ({}))) as { text?: unknown };
  return typeof body.text === "string" ? body.text.trim() : "";
}
