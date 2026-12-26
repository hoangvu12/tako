import type { ListedModel, ModelShelf } from "./contract.ts";
import { everyPage, liveShelf, type ListedButFailsCalls } from "./models.ts";

const MOST_ON_A_PAGE = 1_000;
const HOLDS_CALLS = "bidiGenerateContent";

/** A call needs tools that do not wait, answers said "when idle", and a spoken language that can be set
 * (ai.google.dev/gemini-api/docs/live-api/capabilities, read 2026-12-26); each of these lacks one of the three. */
const LACKS_WHAT_A_CALL_NEEDS = /translate|transcribe|extended-thinking|native-audio|^gemini-(2|3\.1)/;

const FAIL_CALLS: ListedButFailsCalls = {
  "gemini-live-duplex-1": { seenOn: "2026-12-26", whatHappened: "1007 This model only supports Interactions API." },
  "gemini-robotics-er-2-streaming-preview": { seenOn: "2026-12-26", whatHappened: "The requested combination of response modalities (AUDIO) is not supported by the model." },
  "gemini-3.8-live": { seenOn: "2026-12-26", whatHappened: "asked for no function within 20 s, and gave no error" },
};

/** The only models that take `customVocabulary` (the same page, read 2026-12-26). */
const TAKE_WORDS = new Set(["gemini-live-1", "gemini-4-live"]);
export const takesWords = (model: string): boolean => TAKE_WORDS.has(model);

export const geminiAnswering = (apiUrl: string): ModelShelf => liveShelf({ id: "gemini-live-1", name: "Gemini Live 1" }, async (key, signal) => {
  type Page = { models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>; nextPageToken?: string };
  const first = `${apiUrl}/models?pageSize=${MOST_ON_A_PAGE}`;
  const pages = await everyPage<Page>(first, { "x-goog-api-key": key }, signal, ({ nextPageToken }) => nextPageToken && `${first}&pageToken=${encodeURIComponent(nextPageToken)}`);
  return pages.flatMap(({ models = [] }) => models).flatMap(({ name = "", displayName, supportedGenerationMethods = [] }): ListedModel[] => {
    const id = name.replace(/^models\//, "");
    return supportedGenerationMethods.includes(HOLDS_CALLS) && !LACKS_WHAT_A_CALL_NEEDS.test(id) ? [{ id, name: displayName || id }] : [];
  });
}, FAIL_CALLS);
