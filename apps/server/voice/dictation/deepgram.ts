import { ModelRefused, type ListedModel } from "../contract.ts";
import { deepgramHearing } from "../deepgram-models.ts";
import { KEYTERM_LIMIT } from "../deepgram.ts";
import { publishedCode, NOVA_3_LANGUAGES } from "../languages.ts";
import { modelToUse } from "../models.ts";
import { openSocket, refusedBy } from "../service-socket.ts";
import { wordsWithin } from "../words.ts";
import type { DictationService } from "./contract.ts";
import { LiveLine, type Trouble } from "./live-line.ts";

type Message = { type?: string; is_final?: boolean; channel?: { alternatives?: Array<{ transcript?: string }> } };

class DeepgramLine extends LiveLine<Message> {
  private settled = 0;

  sound(pcm: Uint8Array): void {
    if (pcm.length) this.send(pcm);
  }

  protected askForTheRest(): void {
    this.send({ type: "CloseStream" });
  }

  protected receive({ type, is_final: final = false, channel }: Message): void {
    const text = channel?.alternatives?.[0]?.transcript;
    if (type !== "Results" || text === undefined) return;
    this.heard(this.settled, text, final);
    if (final) this.settled += 1;
  }

  protected closedBy(): Trouble {
    return "service";
  }
}

const MIXED = "multi";
/** developers.deepgram.com/docs/keyterm, read 2026-12-26: only Nova-3 models take `keyterm`. */
const takesKeyterms = (model: string): boolean => model.startsWith("nova-3");

function languageFor(language: string, { languages }: ListedModel): string {
  if (!languages) return publishedCode(NOVA_3_LANGUAGES, language) ?? MIXED;
  if (language !== "auto") return publishedCode(languages, language) ?? language;
  return languages.includes(MIXED) ? MIXED : publishedCode(languages, "en") ?? languages[0] ?? "en";
}

/** Deepgram's 429 is too many requests at once, not an empty account. */
const statusMeans = (status: number | undefined) => status === 429 ? "service" : refusedBy(status);

export const createDeepgramDictation = ({ listenUrl, apiUrl }: { listenUrl: string; apiUrl: string }, models = deepgramHearing(apiUrl)): DictationService => ({
  id: "deepgram",
  words: "live",
  models,
  takesVocabulary: (picked = models.recommended.id) => takesKeyterms(picked),
  open: async ({ key, language, vocabulary, personWroteWords, picked }, on, signal) => {
    const model = await modelToUse(models, picked, key, signal), isRecommended = model.id === models.recommended.id;
    const query = new URLSearchParams({
      model: model.id, language: languageFor(language, model),
      encoding: "linear16", sample_rate: "16000", channels: "1",
      interim_results: "true", smart_format: "true", endpointing: "300", mip_opt_out: "true",
    });
    if (personWroteWords && takesKeyterms(model.id)) for (const word of wordsWithin(vocabulary, KEYTERM_LIMIT)) query.append("keyterm", word);
    return openSocket({
      url: `${listenUrl}?${query}`,
      headers: { authorization: `Token ${key}` },
      signal,
      log: () => {},
      // developers.deepgram.com/docs/errors, read 2026-12-26: 400 for a model it does not know or that lacks the language, 403 for one the account may not use.
      refusedBy: (status, { "dg-error": said = "" }) => (status === 400 && !isRecommended) || (status === 403 && /model/i.test(String(said))) ? new ModelRefused("deepgram", "hearing", model) : statusMeans(status),
      line: { onOpen: (ws) => new DeepgramLine(ws, on) },
    });
  },
});
