import { listVoices } from "../tts/gemini.ts";
import type { ListedModel, ModelShelf, Voice } from "./contract.ts";
import { everyPage } from "./models.ts";

const MOST_ON_A_PAGE = 1_000;
const HOLDS_CALLS = "bidiGenerateContent";

/** A call needs tools that do not wait, answers said "when idle", and a spoken language that can be set
 * (ai.google.dev/gemini-api/docs/live-api/capabilities, read 2026-12-26). `gemini-live-duplex-1` closes a call with
 * "This model only supports Interactions API." (seen 2026-12-26); the others lack one of the three. */
const LACKS_WHAT_A_CALL_NEEDS = /duplex|translate|transcribe|extended-thinking|native-audio|^gemini-(2|3\.1)/;

/** The only models that take `customVocabulary` and the voices beyond the first 30 (the same page, read 2026-12-26). */
const LARGER = new Set(["gemini-live-1", "gemini-4-live"]);
export const takesWordsAndEveryVoice = (model: string): boolean => LARGER.has(model);

const headers = (key: string) => ({ "x-goog-api-key": key });

export const geminiAnswering = (apiUrl: string): ModelShelf => ({
  recommended: { id: "gemini-live-1", name: "Gemini Live 1" },
  list: async (key, signal) => {
    type Page = { models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>; nextPageToken?: string };
    const first = `${apiUrl}/models?pageSize=${MOST_ON_A_PAGE}`;
    const pages = await everyPage<Page>(first, headers(key), signal, ({ nextPageToken }) => nextPageToken && `${first}&pageToken=${encodeURIComponent(nextPageToken)}`);
    return pages.flatMap(({ models = [] }) => models).flatMap(({ name = "", displayName, supportedGenerationMethods = [] }): ListedModel[] => {
      const id = name.replace(/^models\//, "");
      return supportedGenerationMethods.includes(HOLDS_CALLS) && !LACKS_WHAT_A_CALL_NEEDS.test(id) ? [{ id, name: displayName || id }] : [];
    });
  },
});

export const FIRST_VOICES: readonly Voice[] = listVoices().map(({ id, label }) => ({ id, name: label }));

export async function geminiVoices(apiUrl: string, key: string, signal: AbortSignal): Promise<readonly Voice[]> {
  type Page = { voices?: Array<{ id?: string; display_name?: string; description?: string; persona?: string; language_code?: string }>; next_page_token?: string };
  const first = `${apiUrl}/voices?type=prebuilt&page_size=${MOST_ON_A_PAGE}`;
  const pages = await everyPage<Page>(first, headers(key), signal, ({ next_page_token: next }) => next && `${first}&page_token=${encodeURIComponent(next)}`);
  const known = new Set(FIRST_VOICES.map(({ id }) => id));
  const others = pages.flatMap(({ voices = [] }) => voices).flatMap(({ id, display_name: name, description, persona, language_code: language }): Voice[] => {
    const line = persona || description;
    return id && !known.has(id) ? [{ id, name: name || id, ...(line ? { line } : {}), ...(language ? { languages: [language] } : {}) }] : [];
  });
  return [...FIRST_VOICES, ...others];
}
