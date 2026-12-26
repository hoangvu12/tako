import { CallRefused, type ListedModel, type ModelShelf } from "./contract.ts";
import { everyPage, type SeenFailing } from "./models.ts";

const STANDARD = { group: "Standard", usdPerMinute: 0.075 };
const ADVANCED = { group: "Advanced", usdPerMinute: 0.163 };

/** deepgram.com/pricing, read 2026-12-26. Its list of models gives no prices. */
const STANDARD_MODELS = new Set([
  "claude-haiku-5-5", "claude-haiku-4-5", "gpt-6-luna", "gpt-5.4-mini",
  "gpt-5.4-nano", "gpt-4.1-mini", "gpt-4o-mini", "gemini-3.8-flash", "gemini-3.6-flash",
  "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-2.5-flash-lite",
  "nvidia/nemotron-3.5-lightning-30b-a3b", "openai/gpt-oss-20b",
]);
const ADVANCED_MODELS = new Set([
  "claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6", "gpt-5.5",
  "gpt-5.2", "gpt-4.1", "gpt-4o", "gemini-3.1-pro-preview",
]);
const priceOf = (id: string) => STANDARD_MODELS.has(id) ? { price: STANDARD } : ADVANCED_MODELS.has(id) ? { price: ADVANCED } : {};

const COMPANIES = [["claude-", "anthropic"], ["gemini-", "google"], ["nvidia/", "nvidia"], ["openai/", "groq"], ["gpt-", "open_ai"]] as const;
export const companyOf = (model: string): string | undefined => COMPANIES.find(([start]) => model.startsWith(start))?.[1];

/** These reason unless told not to, and OpenAI's Chat Completions, which Deepgram asks, then takes no functions
 * (developers.openai.com/api/docs/models/gpt-6-luna and the page of each, read 2026-12-26; seen that day for gpt-6-luna).
 * `reasoning_mode` is that setting, and only for models that have it (developers.deepgram.com/reference/voice-agent/voice-agent). */
const REASONS_UNLESS_TOLD = /^gpt-(5\.[5-9]|[6-9])/;
export const reasoningFor = (model: string): { reasoning_mode?: "none" } => REASONS_UNLESS_TOLD.test(model) ? { reasoning_mode: "none" } : {};

const NO_FUNCTION_ASKED = { seen: "2026-12-26", what: "asked for no function within 20 s, and gave no error" };
const FAIL_CALLS: SeenFailing = {
  "gpt-5.1": NO_FUNCTION_ASKED,
  "gpt-5.4": NO_FUNCTION_ASKED,
  "gpt-5.6-luna": NO_FUNCTION_ASKED,
  "gpt-5.6-terra": NO_FUNCTION_ASKED,
  "gpt-6.1-terra": { seen: "2026-12-26", what: 'asked for no function within 20 s, and gave no error; its page at OpenAI says "Tool calling requires the Responses API."' },
};

export const DEEPGRAM_ANSWERS_WITH = { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", price: STANDARD };

export const deepgramAnswering = (agentUrl: string): ModelShelf => ({
  recommended: DEEPGRAM_ANSWERS_WITH,
  list: async (key, signal) => {
    const listUrl = agentUrl.replace(/^ws/, "http").replace(/converse$/, "settings/think/models");
    const [answer] = await everyPage<{ models?: Array<{ id: string; name: string; provider: string }> }>(listUrl, { authorization: `Token ${key}` }, signal, () => undefined);
    if (!answer?.models) throw new CallRefused("service", "no list in the answer");
    return answer.models.filter(({ id, provider }) => companyOf(id) === provider && !Object.hasOwn(FAIL_CALLS, id)).map(({ id, name }) => ({ id, name, ...priceOf(id) }));
  },
});

type Listed = { stt?: Array<{ canonical_name?: string; architecture?: string; languages?: string[]; streaming?: boolean }> };

const NOT_ON_THE_DICTATION_ADDRESS = /^(flux|whisper)/;
const NOVA_3_AGAIN = "nova-3-general";
const readable = (id: string): string => id.replace(/-(?=[a-z])/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

export const deepgramHearing = (apiUrl: string): ModelShelf => ({
  recommended: { id: "nova-3", name: "Nova-3" },
  list: async (key, signal) => {
    const [answer] = await everyPage<Listed>(`${apiUrl}/models`, { authorization: `Token ${key}` }, signal, () => undefined);
    if (!answer?.stt) throw new CallRefused("service", "no list in the answer");
    const heard = new Map<string, Set<string>>();
    for (const { canonical_name: id, architecture = "", languages = [], streaming } of answer.stt) {
      if (!id || !streaming || id === NOVA_3_AGAIN || NOT_ON_THE_DICTATION_ADDRESS.test(id) || NOT_ON_THE_DICTATION_ADDRESS.test(architecture)) continue;
      heard.set(id, new Set([...heard.get(id) ?? [], ...languages]));
    }
    return [...heard].map(([id, languages]): ListedModel => ({ id, name: readable(id), languages: [...languages] }));
  },
});
