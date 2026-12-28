const range = <Min extends number, Max extends number>(min: Min, max: Max) => ({ kind: "range", min, max, step: 0.05 }) as const;

/** The speeds each part that speaks on calls takes. What is not here takes words (Gemini, OpenAI's own calls, ElevenLabs' agents without a speed) or only its normal speed (Eleven v3 and v4, Phonon). */
export const SPEEDS_TAKEN = {
  /** developers.deepgram.com/docs/tts-voice-controls, read 2026-12-27. */
  deepgramEnglish: range(0.5, 1.5),
  deepgramOtherLanguages: range(0.85, 1.15),
  /** Eleven v3 and v4 take none: elevenlabs.io/docs/eleven-agents/customization/voice/speed-control, read 2026-12-27. */
  elevenLabsFlash: range(0.7, 1.2),
  /** Takes 0.25 too, slower than anyone listens: developers.openai.com/api/reference/resources/realtime/client-events, read 2026-12-27. */
  openaiSpeaking: range(0.5, 1.5),
  /** docs.grok.com/developers/model-capabilities/audio/text-to-speech, read 2026-12-27. */
  xai: range(0.7, 1.5),
  kokoro: range(0.7, 1.4),
};

const taken = Object.values(SPEEDS_TAKEN);
export const SLOWEST_SPEED = Math.min(...taken.map(({ min }) => min));
export const FASTEST_SPEED = Math.max(...taken.map(({ max }) => max));

export const isVoiceSpeed = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d(\.\d{1,2})?$/.test(value)) return false;
  const speed = Number(value);
  return speed >= SLOWEST_SPEED && speed <= FASTEST_SPEED && Math.round(speed * 100) % 5 === 0;
};
export const VOICE_SPEED_RULE = `a number from ${SLOWEST_SPEED} to ${FASTEST_SPEED} in steps of 0.05`;
