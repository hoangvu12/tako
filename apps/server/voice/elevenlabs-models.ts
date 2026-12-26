import { CallRefused, type ModelShelf } from "./contract.ts";
import { datedShelf, everyPage, type SeenRefusing } from "./models.ts";

type Listed = { llms?: Array<{ llm: string; is_checkpoint: boolean; deprecation_info?: { is_deprecated: boolean } | null }> };

const THE_PERSONS_OWN_SERVER = "custom-llm";
const readable = (id: string): string => id.replace(/(\d)-(?=\d+(?:-|$))/g, "$1.").replaceAll("-", " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase()).replace(/^Gpt /, "GPT-").replace(/^Glm /, "GLM ");

const REFUSE_CALLS: SeenRefusing = {};

export const ELEVENLABS_ANSWERS_WITH = { id: "glm-52", name: "GLM 5.2" };

export const elevenLabsAnswering = (apiUrl: string): ModelShelf => ({
  recommended: ELEVENLABS_ANSWERS_WITH,
  list: async (key, signal) => {
    const [answer] = await everyPage<Listed>(`${apiUrl}/convai/llm/list`, { "xi-api-key": key }, signal, () => undefined);
    if (!answer?.llms) throw new CallRefused("service", "no list in the answer");
    return answer.llms.filter(({ llm, is_checkpoint, deprecation_info: old }) => llm !== THE_PERSONS_OWN_SERVER && !Object.hasOwn(REFUSE_CALLS, llm) && !is_checkpoint && !old?.is_deprecated).map(({ llm }) => ({ id: llm, name: readable(llm) }));
  },
});

/** The two a call was held with (seen 2026-12-26). The schema also lists the Flash, Turbo and Multilingual ones, which close a call at once, and `eleven_v4`, not tried. */
export const ELEVENLABS_VOICE = datedShelf(
  { id: "eleven_v4_turbo", name: "Eleven v4 Turbo" },
  { id: "eleven_v3_conversational", name: "Eleven v3 Conversational" },
);

/** elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime, read 2026-12-26. */
export const ELEVENLABS_HEARING = datedShelf(
  { id: "scribe_v2_realtime", name: "Scribe v2 Realtime" },
  { id: "scribe_v3_live", name: "Scribe v3 Live" },
);
