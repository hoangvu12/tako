/** Moonshine base hears only English and Kokoro speaks through an English lexicon. */
export function builtInVoiceKnows(language: string | undefined): boolean {
  return !language || language.split("-")[0]!.toLowerCase() === "en";
}
